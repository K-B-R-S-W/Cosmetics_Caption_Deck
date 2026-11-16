"""Alignment backend and the validation applied to every result."""

from __future__ import annotations

import importlib
import math
import os
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Protocol

TAIL_WINDOW_SECONDS = 0.05
TAIL_MIN_DURATION_SECONDS = 1.5
END_TOLERANCE_SECONDS = 0.05


class AlignmentValidationError(Exception):
    """The backend result cannot be trusted. Maps to validation_failed."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


class AlignmentFailedError(Exception):
    """The model or package failed while aligning."""


@dataclass(frozen=True)
class RawWord:
    text: str
    start: float
    end: float


@dataclass(frozen=True)
class BackendResult:
    words: Sequence[RawWord]
    emission_sec: float
    align_sec: float


@dataclass(frozen=True)
class AlignedWord:
    id: str
    start: float
    end: float


@dataclass(frozen=True)
class AlignOutcome:
    words: tuple[AlignedWord, ...]
    tail_stretched: bool
    emission_sec: float
    align_sec: float


class AlignerBackend(Protocol):
    def align(
        self,
        audio_path: str,
        words: Sequence[str],
        language: str,
    ) -> BackendResult: ...


def available_cpu_count() -> int:
    try:
        affinity = os.sched_getaffinity(0)  # type: ignore[attr-defined]
        if affinity:
            return max(1, len(affinity))
    except (AttributeError, OSError):
        pass
    return max(1, os.cpu_count() or 1)


def configure_torch_threads(torch_module: Any | None = None) -> int:
    """Set torch intra-op threads to the CPUs this process may actually use."""

    threads = available_cpu_count()
    torch = torch_module
    if torch is None:
        try:
            torch = importlib.import_module("torch")
        except ImportError:
            return threads
    torch.set_num_threads(threads)
    return threads


def _read_field(item: Any, key: str) -> Any:
    if isinstance(item, dict):
        return item.get(key)
    return getattr(item, key, None)


class RealAlignerBackend:
    """The exact Colab sequence, with timings split for metrics."""

    def __init__(self, model: Any, tokenizer: Any, *, batch_size: int = 4) -> None:
        self._model = model
        self._tokenizer = tokenizer
        self._batch_size = batch_size

    def align(
        self,
        audio_path: str,
        words: Sequence[str],
        language: str,
    ) -> BackendResult:
        try:
            package = importlib.import_module("ctc_forced_aligner")
            load_audio = package.load_audio
            generate_emissions = package.generate_emissions
            preprocess_text = package.preprocess_text
            get_alignments = package.get_alignments
            get_spans = package.get_spans
            postprocess_results = package.postprocess_results
        except (ImportError, AttributeError) as error:
            raise AlignmentFailedError("ctc_forced_aligner is not installed") from error

        try:
            waveform = load_audio(audio_path, self._model.dtype, self._model.device)
            emission_started = time.monotonic()
            emissions, stride = generate_emissions(
                self._model,
                waveform,
                batch_size=self._batch_size,
            )
            emission_sec = time.monotonic() - emission_started

            align_started = time.monotonic()
            tokens_starred, text_starred = preprocess_text(
                " ".join(words),
                romanize=True,
                language=language,
                split_size="word",
            )
            segments, scores, blank = get_alignments(
                emissions,
                tokens_starred,
                self._tokenizer,
            )
            blank_token = self._tokenizer.decode(blank) if isinstance(blank, int) else blank
            spans = get_spans(tokens_starred, segments, blank_token)
            results = postprocess_results(text_starred, spans, stride, scores)
            align_sec = time.monotonic() - align_started
        except AlignmentFailedError:
            raise
        except Exception as error:  # package internals raise bare exceptions
            raise AlignmentFailedError(f"alignment failed ({type(error).__name__})") from error

        aligned: list[RawWord] = []
        for item in results:
            text = _read_field(item, "text")
            if text == "<star>":
                continue
            start = _read_field(item, "start")
            end = _read_field(item, "end")
            if not isinstance(start, (int, float)) or not isinstance(end, (int, float)):
                raise AlignmentFailedError("alignment result lacks numeric times")
            aligned.append(RawWord(text=str(text), start=float(start), end=float(end)))
        return BackendResult(words=aligned, emission_sec=emission_sec, align_sec=align_sec)


def align_words(
    backend: AlignerBackend,
    audio_path: str,
    ids: Sequence[str],
    texts: Sequence[str],
    duration_seconds: float,
    *,
    language: str,
) -> AlignOutcome:
    """Align and map results back to input ids by position."""

    if len(ids) != len(texts):
        raise AlignmentValidationError("id and text counts differ")
    if not ids:
        raise AlignmentValidationError("no words to align")

    try:
        result = backend.align(audio_path, list(texts), language)
    except AlignmentFailedError:
        raise
    except Exception as error:
        raise AlignmentFailedError(f"backend failed ({type(error).__name__})") from error

    raw_words = list(result.words)
    if len(raw_words) != len(ids):
        raise AlignmentValidationError(
            f"aligned word count {len(raw_words)} does not match input {len(ids)}"
        )

    aligned: list[AlignedWord] = []
    previous_start = -math.inf
    for word_id, raw in zip(ids, raw_words):
        start = float(raw.start)
        end = float(raw.end)
        if not math.isfinite(start) or not math.isfinite(end):
            raise AlignmentValidationError("word time is not finite")
        if start < -1e-9:
            raise AlignmentValidationError("word start is negative")
        if start > end + 1e-9:
            raise AlignmentValidationError("word end precedes start")
        if end > duration_seconds + END_TOLERANCE_SECONDS:
            raise AlignmentValidationError("word end exceeds audio duration")
        if start < previous_start:
            raise AlignmentValidationError("word starts are not non-decreasing")
        previous_start = start
        aligned.append(AlignedWord(id=word_id, start=start, end=end))

    last = aligned[-1]
    tail_stretched = (
        abs(last.end - duration_seconds) <= TAIL_WINDOW_SECONDS
        and (last.end - last.start) > TAIL_MIN_DURATION_SECONDS
    )

    return AlignOutcome(
        words=tuple(aligned),
        tail_stretched=tail_stretched,
        emission_sec=float(result.emission_sec),
        align_sec=float(result.align_sec),
    )
