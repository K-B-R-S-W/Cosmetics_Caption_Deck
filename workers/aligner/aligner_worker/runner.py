"""Worker loop for the Fly Machine.

Usage: python -m aligner_worker.runner

The model starts loading on a background thread immediately. The process then
claims one job at a time, aligns it, reports completion, and exits 0 after the
queue has stayed empty for ALIGNER_IDLE_EXIT_SEC so Fly can stop the Machine.
"""

from __future__ import annotations

import json
import os
import signal
import sys
import threading
import time
import uuid
from collections.abc import Callable
from contextlib import AbstractContextManager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol, TextIO

from . import audio
from .align import (
    AlignedWord,
    AlignerBackend,
    AlignmentFailedError,
    AlignmentValidationError,
    align_words,
    available_cpu_count,
)
from .api import (
    AlignerApi,
    ApiError,
    ApiFinalError,
    ClaimedJob,
    JobPayloadError,
    WordTiming,
)
from .config import Config, ConfigError, load_config
from .constants import FAIL_CODES, MODEL_ID
from .model import ModelHolder, ModelLoadError

_GENERIC_MESSAGES = {
    "audio_download_failed": "audio download failed",
    "audio_invalid": "audio is invalid",
    "too_long": "audio is too long",
    "alignment_failed": "alignment failed",
    "validation_failed": "alignment result failed validation",
    "timeout": "job timed out",
    "oom": "out of memory",
    "internal": "internal worker error",
}


class WorkerStopping(Exception):
    """SIGTERM arrived while a job was between safe steps."""


class ApiLike(Protocol):
    def claim(self, worker_id: str, model: str) -> ClaimedJob | None: ...

    def complete(
        self,
        job_id: str,
        attempt_token: str,
        words: list[WordTiming],
        metrics: dict[str, Any],
    ) -> int: ...

    def fail(
        self,
        job_id: str,
        attempt_token: str,
        code: str,
        message: str,
        *,
        timeout: float | None = None,
    ) -> int: ...


class ModelLike(Protocol):
    def start(self) -> None: ...

    def wait(self, timeout: float | None = None) -> bool: ...

    def backend(self) -> AlignerBackend: ...


@dataclass(frozen=True)
class PreparedLike:
    path: Path
    duration_seconds: float


def peak_rss_mb() -> float:
    """Best-effort peak RSS in MiB. Returns 0 when unavailable."""

    try:
        import resource

        usage = resource.getrusage(resource.RUSAGE_SELF)
        value = float(usage.ru_maxrss)
        if sys.platform == "darwin":
            value /= 1024 * 1024
        else:
            value /= 1024
        return round(value, 1)
    except (ImportError, AttributeError, OSError):
        return _windows_peak_rss_mb()


def _windows_peak_rss_mb() -> float:
    if sys.platform != "win32":
        return 0.0
    try:
        import ctypes
        from ctypes import wintypes

        class ProcessMemoryCounters(ctypes.Structure):
            _fields_ = [
                ("cb", wintypes.DWORD),
                ("PageFaultCount", wintypes.DWORD),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]

        counters = ProcessMemoryCounters()
        counters.cb = ctypes.sizeof(counters)
        process = ctypes.windll.kernel32.GetCurrentProcess()
        if ctypes.windll.psapi.GetProcessMemoryInfo(
            process,
            ctypes.byref(counters),
            counters.cb,
        ):
            return round(counters.PeakWorkingSetSize / (1024 * 1024), 1)
    except (AttributeError, OSError, TypeError, ValueError):
        pass
    return 0.0


def machine_id() -> str:
    for name in ("FLY_MACHINE_ID", "FLY_ALLOC_ID"):
        value = os.environ.get(name, "").strip()
        if value:
            return value
    return f"aligner-{uuid.uuid4().hex[:12]}"


@dataclass
class Worker:
    config: Config
    api: ApiLike | None = None
    model: ModelLike | None = None
    clock: Callable[[], float] = time.monotonic
    sleep: Callable[[float], None] | None = None
    prepare: Callable[..., AbstractContextManager[PreparedLike]] = audio.prepared_audio
    rss: Callable[[], float] = peak_rss_mb
    exit_fn: Callable[[int], None] = os._exit
    log_stream: TextIO | None = None
    worker_id: str | None = None
    stop_event: threading.Event | None = None
    threads: Callable[[], int] = available_cpu_count
    watchdog_timeout: float | None = None
    _active_job: ClaimedJob | None = field(default=None, init=False, repr=False)

    def __post_init__(self) -> None:
        if self.api is None:
            self.api = AlignerApi(self.config.api_base, self.config.shared_secret)
        if self.model is None:
            self.model = ModelHolder(self.config.model_dir)
        self.stop = self.stop_event or threading.Event()
        self._log_stream = self.log_stream or sys.stdout
        self._worker_id = self.worker_id or machine_id()
        self._sleep = self.sleep
        self._watchdog_seconds = (
            self.config.job_timeout_sec
            if self.watchdog_timeout is None
            else self.watchdog_timeout
        )

    # ------------------------------------------------------------------ logging

    def log(self, record: dict[str, Any]) -> None:
        try:
            self._log_stream.write(json.dumps(record, separators=(",", ":"), sort_keys=True) + "\n")
            self._log_stream.flush()
        except (OSError, ValueError):
            pass

    # ------------------------------------------------------------------- signals

    def install_signal_handlers(self) -> bool:
        if threading.current_thread() is not threading.main_thread():
            return False
        try:
            signal.signal(signal.SIGTERM, self._on_signal)
            return True
        except (AttributeError, OSError, ValueError):
            return False

    def _on_signal(self, signum: int, frame: Any) -> None:
        self.stop.set()

    # --------------------------------------------------------------- wait helper

    def _wait(self, seconds: float) -> None:
        if self._sleep is not None:
            self._sleep(seconds)
            return
        self.stop.wait(seconds)

    # ---------------------------------------------------------------------- loop

    def run(self) -> int:
        self.install_signal_handlers()
        self.model.start()
        last_activity = self.clock()
        while True:
            if self.stop.is_set():
                self.log({"event": "worker_exit", "reason": "signal"})
                return 0
            try:
                job = self.api.claim(self._worker_id, MODEL_ID)
            except ApiFinalError as error:
                self.log(
                    {
                        "event": "claim_rejected",
                        "status": error.status,
                        "path": error.path,
                    }
                )
                return 2
            except JobPayloadError as error:
                self.log({"event": "claim_invalid", "jobId": error.job_id})
                if error.job_id and error.attempt_token:
                    self._safe_fail(
                        error.job_id,
                        error.attempt_token,
                        "validation_failed",
                        "claim payload failed validation",
                    )
                job = None
            except ApiError as error:
                self.log({"event": "claim_failed", "error": type(error).__name__})
                job = None

            if job is not None:
                last_activity = self.clock()
                self._process(job)
                continue

            if self.clock() - last_activity >= self.config.idle_exit_sec:
                self.log({"event": "worker_exit", "reason": "idle"})
                return 0
            self._wait(self.config.poll_sec)

    # ---------------------------------------------------------------- one job

    def _process(self, job: ClaimedJob) -> None:
        self._active_job = job
        finished = threading.Event()
        timer = threading.Timer(
            self._watchdog_seconds,
            self._watchdog_fire,
            args=(job, finished),
        )
        timer.daemon = True
        timer.start()

        started = self.clock()
        metrics: dict[str, Any] = {
            "audioSec": None,
            "downloadSec": None,
            "modelWaitSec": None,
            "emissionSec": None,
            "alignSec": None,
            "peakRssMb": None,
            "threads": self.threads(),
            "model": MODEL_ID,
            "tailStretched": False,
        }
        words: list[AlignedWord] = []
        outcome = "failed"
        code: str | None = None

        try:
            prepare_started = self.clock()
            with self.prepare(
                job.audio.url,
                self.config.data_dir,
                max_bytes=job.audio.max_bytes,
                max_audio_sec=self.config.max_audio_sec,
            ) as prepared:
                metrics["downloadSec"] = round(self.clock() - prepare_started, 3)
                metrics["audioSec"] = round(prepared.duration_seconds, 3)

                if self.stop.is_set():
                    raise WorkerStopping

                model_wait_started = self.clock()
                self._wait_for_model()
                metrics["modelWaitSec"] = round(self.clock() - model_wait_started, 3)

                if self.stop.is_set():
                    raise WorkerStopping

                backend = self.model.backend()
                aligned = align_words(
                    backend,
                    str(prepared.path),
                    [word.id for word in job.words],
                    [word.text for word in job.words],
                    prepared.duration_seconds,
                    language=job.language,
                )
                words = list(aligned.words)
                metrics["emissionSec"] = round(aligned.emission_sec, 3)
                metrics["alignSec"] = round(aligned.align_sec, 3)
                metrics["tailStretched"] = bool(aligned.tail_stretched)

            metrics["peakRssMb"] = round(float(self.rss()), 1)
            if self.stop.is_set():
                raise WorkerStopping

            status = self.api.complete(
                job.job_id,
                job.attempt_token,
                words,
                metrics,
            )
            if status in (409, 410):
                outcome = "job_gone"
            else:
                outcome = "completed"
        except WorkerStopping:
            outcome = "stopping"
            self._safe_fail(
                job.job_id,
                job.attempt_token,
                "internal",
                _GENERIC_MESSAGES["internal"],
            )
        except audio.AudioError as error:
            code = error.code if error.code in FAIL_CODES else "internal"
            outcome = f"failed:{code}"
            self._safe_fail(job.job_id, job.attempt_token, code, _GENERIC_MESSAGES[code])
        except ModelLoadError:
            code = "alignment_failed"
            outcome = f"failed:{code}"
            self._safe_fail(
                job.job_id,
                job.attempt_token,
                code,
                _GENERIC_MESSAGES[code],
            )
        except AlignmentValidationError:
            code = "validation_failed"
            outcome = f"failed:{code}"
            self._safe_fail(
                job.job_id,
                job.attempt_token,
                code,
                _GENERIC_MESSAGES[code],
            )
        except AlignmentFailedError:
            code = "alignment_failed"
            outcome = f"failed:{code}"
            self._safe_fail(
                job.job_id,
                job.attempt_token,
                code,
                _GENERIC_MESSAGES[code],
            )
        except MemoryError:
            code = "oom"
            outcome = f"failed:{code}"
            self._safe_fail(job.job_id, job.attempt_token, code, _GENERIC_MESSAGES[code])
        except ApiError as error:
            outcome = "complete_failed"
            self.log(
                {
                    "event": "complete_failed",
                    "jobId": job.job_id,
                    "error": type(error).__name__,
                }
            )
        except Exception as error:
            code = "internal"
            outcome = f"failed:{code}"
            self._safe_fail(
                job.job_id,
                job.attempt_token,
                code,
                _GENERIC_MESSAGES[code],
            )
            self.log(
                {
                    "event": "unexpected_error",
                    "jobId": job.job_id,
                    "error": type(error).__name__,
                }
            )
        finally:
            finished.set()
            timer.cancel()
            self._active_job = None
            record = {
                "event": "job",
                "jobId": job.job_id,
                "wordCount": len(job.words),
                "outcome": outcome,
                **metrics,
                "elapsedSec": round(self.clock() - started, 3),
            }
            self.log(record)

    def _wait_for_model(self) -> None:
        while not self.model.wait(0.5):
            if self.stop.is_set():
                raise WorkerStopping

    def _safe_fail(
        self,
        job_id: str,
        attempt_token: str,
        code: str,
        message: str,
    ) -> None:
        try:
            self.api.fail(job_id, attempt_token, code, message)
        except ApiError as error:
            self.log(
                {
                    "event": "fail_post_failed",
                    "jobId": job_id,
                    "code": code,
                    "error": type(error).__name__,
                }
            )

    # ----------------------------------------------------------------- watchdog

    def _watchdog_fire(self, job: ClaimedJob, finished: threading.Event) -> None:
        if finished.is_set():
            return
        self.log({"event": "job_timeout", "jobId": job.job_id})
        try:
            self.api.fail(
                job.job_id,
                job.attempt_token,
                "timeout",
                _GENERIC_MESSAGES["timeout"],
                timeout=5.0,
            )
        except ApiError:
            pass
        self.exit_fn(3)


def main(argv: list[str] | None = None) -> int:
    args = argv or []
    if args:
        print("aligner_worker.runner takes no arguments", file=sys.stderr)
        return 2
    try:
        config = load_config()
    except ConfigError as error:
        print(f"aligner worker configuration error: {error}", file=sys.stderr)
        return 2
    return Worker(config).run()


if __name__ == "__main__":
    raise SystemExit(main())
