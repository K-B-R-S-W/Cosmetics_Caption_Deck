"""Manual sizing benchmark: python -m aligner_worker.bench --audio ... --words ...

Prints one JSON object with load, emission and alignment time, thread count and
peak RSS. Run it on the throwaway Fly Machine to choose the final size.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Any

from . import audio
from .align import align_words, configure_torch_threads
from .model import load_backend
from .runner import peak_rss_mb


def load_words(path: Path | str) -> list[str]:
    with open(path, encoding="utf-8-sig") as handle:
        payload = json.load(handle)
    if isinstance(payload, dict) and isinstance(payload.get("words"), list):
        items = payload["words"]
    elif isinstance(payload, list):
        items = payload
    else:
        raise ValueError("words JSON must be a list or an object with a words list")

    words: list[str] = []
    for item in items:
        if isinstance(item, str):
            words.append(item)
        elif isinstance(item, dict) and isinstance(item.get("text"), str):
            words.append(item["text"])
        else:
            raise ValueError("word entries must be strings or objects with text")
    if not words:
        raise ValueError("words JSON is empty")
    return words


def _duration(path: Path) -> float:
    info = audio.inspect_wav(path)
    if info is None or info.sample_rate <= 0:
        raise ValueError("audio is not a readable WAV file")
    return info.duration_seconds


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Measure aligner cost on one audio file.")
    parser.add_argument("--audio", required=True, help="local WAV path or http(s) URL")
    parser.add_argument("--words", required=True, help="JSON file with words")
    parser.add_argument(
        "--model-dir",
        default=os.environ.get("ALIGNER_MODEL_DIR") or None,
        help="local model directory (default: ALIGNER_MODEL_DIR or the HF repo)",
    )
    parser.add_argument("--language", default="sin")
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--max-audio-sec", type=float, default=300.0)
    parser.add_argument("--max-bytes", type=int, default=52_428_800)
    parser.add_argument("--data-dir", default="/tmp/aligner")
    args = parser.parse_args(argv)

    words = load_words(args.words)
    threads = configure_torch_threads()

    if args.audio.startswith("https://") or args.audio.startswith("http://"):
        with audio.prepared_audio(
            args.audio,
            args.data_dir,
            max_bytes=args.max_bytes,
            max_audio_sec=args.max_audio_sec,
        ) as prepared:
            return _run(prepared.path, prepared.duration_seconds, words, args, threads)

    path = Path(args.audio)
    return _run(path, _duration(path), words, args, threads)


def _run(
    path: Path,
    duration: float,
    words: list[str],
    args: argparse.Namespace,
    threads: int,
) -> int:
    loaded_started = time.monotonic()
    backend = load_backend(args.model_dir)
    load_sec = time.monotonic() - loaded_started

    started = time.monotonic()
    outcome = align_words(
        backend,
        str(path),
        [f"w{index}" for index in range(len(words))],
        words,
        duration,
        language=args.language,
    )
    total_sec = time.monotonic() - started

    report: dict[str, Any] = {
        "words": len(words),
        "audioSec": round(duration, 3),
        "modelLoadSec": round(load_sec, 3),
        "emissionSec": round(outcome.emission_sec, 3),
        "alignSec": round(outcome.align_sec, 3),
        "alignCallSec": round(total_sec, 3),
        "threads": threads,
        "peakRssMb": round(float(peak_rss_mb()), 1),
        "tailStretched": outcome.tail_stretched,
    }
    print(json.dumps(report, separators=(",", ":"), sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
