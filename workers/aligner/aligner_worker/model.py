"""Background model loading.

The model is loaded once at boot on a daemon thread while the worker talks to
Vercel. A failed load is retained and reported per job, never retried in a
crash loop.
"""

from __future__ import annotations

import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

from .align import AlignerBackend, RealAlignerBackend, configure_torch_threads
from .constants import MODEL_ID


class ModelLoadError(Exception):
    """The model could not be loaded. Maps to alignment_failed."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def load_backend(model_dir: Path | str | None) -> AlignerBackend:
    """Load the pinned model, from a local directory when configured."""

    import torch

    from ctc_forced_aligner import load_alignment_model

    configure_torch_threads(torch)
    if model_dir is not None:
        model, tokenizer = load_alignment_model(
            "cpu",
            model_path=str(model_dir),
            dtype=torch.float32,
        )
    else:
        model, tokenizer = load_alignment_model("cpu", dtype=torch.float32)
    return RealAlignerBackend(model, tokenizer)


class ModelHolder:
    """Starts loading immediately and exposes readiness to the runner."""

    def __init__(
        self,
        model_dir: Path | str | None = None,
        *,
        loader: Callable[[Path | str | None], AlignerBackend] | None = None,
    ) -> None:
        self._model_dir = model_dir
        self._loader = loader or load_backend
        self._ready = threading.Event()
        self._thread: threading.Thread | None = None
        self._backend: AlignerBackend | None = None
        self._error: BaseException | None = None

    def start(self) -> None:
        if self._thread is not None:
            return
        self._thread = threading.Thread(
            target=self._load,
            name="aligner-model-loader",
            daemon=True,
        )
        self._thread.start()

    def _load(self) -> None:
        try:
            self._backend = self._loader(self._model_dir)
        except BaseException as error:  # keep the reason for the first job
            self._error = error
        finally:
            self._ready.set()

    def wait(self, timeout: float | None = None) -> bool:
        return self._ready.wait(timeout)

    @property
    def error(self) -> BaseException | None:
        return self._error

    @property
    def ready(self) -> bool:
        return self._ready.is_set()

    def backend(self) -> AlignerBackend:
        self.start()
        if not self._ready.wait():
            raise ModelLoadError("model is not loaded yet")
        if self._error is not None:
            raise ModelLoadError(f"model load failed ({type(self._error).__name__})")
        if self._backend is None:
            raise ModelLoadError("model load produced no backend")
        return self._backend


def model_identity() -> str:
    return MODEL_ID
