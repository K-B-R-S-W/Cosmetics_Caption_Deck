"""Signed HTTP client for the Vercel aligner endpoints (standard library only)."""

from __future__ import annotations

import json
import socket
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from . import signing

CLAIM_PATH = "/api/internal/aligner/claim"
COMPLETE_PATH = "/api/internal/aligner/complete"
FAIL_PATH = "/api/internal/aligner/fail"

_MAX_RESPONSE_BYTES = 1_048_576


class ApiError(Exception):
    """A call failed after the allowed attempts (network or 5xx)."""


class ApiFinalError(ApiError):
    """A 4xx response. Retrying cannot help."""

    def __init__(self, status: int, path: str) -> None:
        super().__init__(f"final HTTP {status} for {path}")
        self.status = status
        self.path = path


class JobPayloadError(Exception):
    """The claim response did not match the agreed job shape."""

    def __init__(self, message: str, job_id: str | None = None, attempt_token: str | None = None) -> None:
        super().__init__(message)
        self.job_id = job_id
        self.attempt_token = attempt_token


@dataclass(frozen=True)
class AudioSpec:
    url: str
    duration_seconds: float
    sample_rate: int
    channels: int
    max_bytes: int


@dataclass(frozen=True)
class JobWord:
    id: str
    text: str


@dataclass(frozen=True)
class ClaimedJob:
    job_id: str
    attempt_token: str
    lease_seconds: int
    language: str
    audio: AudioSpec
    words: tuple[JobWord, ...]


@dataclass(frozen=True)
class WordTiming:
    id: str
    start: float
    end: float


def _string(record: Mapping[str, Any], key: str) -> str | None:
    value = record.get(key)
    return value if isinstance(value, str) else None


def _number(record: Mapping[str, Any], key: str) -> float | None:
    value = record.get(key)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value)


def parse_claim(payload: Any) -> ClaimedJob | None:
    """Parse the claim response body. Returns None for an empty queue."""

    if not isinstance(payload, dict):
        raise JobPayloadError("claim response is not an object")
    job = payload.get("job")
    if job is None:
        return None
    if not isinstance(job, dict):
        raise JobPayloadError("job is not an object")

    job_id = _string(job, "jobId")
    attempt_token = _string(job, "attemptToken")
    if not job_id or not attempt_token:
        raise JobPayloadError("job identity is missing")

    language = _string(job, "language") or "sin"
    lease = job.get("leaseSeconds")
    lease_seconds = int(lease) if isinstance(lease, (int, float)) and not isinstance(lease, bool) else 900

    audio = job.get("audio")
    if not isinstance(audio, dict):
        raise JobPayloadError("audio is missing", job_id, attempt_token)
    url = _string(audio, "url")
    duration = _number(audio, "durationSeconds")
    sample_rate = _number(audio, "sampleRate")
    channels = _number(audio, "channels")
    max_bytes = _number(audio, "maxBytes")
    if not url or not (url.startswith("https://") or url.startswith("http://")):
        raise JobPayloadError("audio URL is invalid", job_id, attempt_token)
    if duration is None or duration <= 0:
        raise JobPayloadError("audio duration is invalid", job_id, attempt_token)
    if sample_rate is None or sample_rate <= 0 or channels is None or channels <= 0:
        raise JobPayloadError("audio format is invalid", job_id, attempt_token)
    if max_bytes is None or max_bytes <= 0:
        raise JobPayloadError("audio byte cap is invalid", job_id, attempt_token)

    raw_words = job.get("words")
    if not isinstance(raw_words, list) or not raw_words:
        raise JobPayloadError("words are missing", job_id, attempt_token)
    words: list[JobWord] = []
    for item in raw_words:
        if not isinstance(item, dict):
            raise JobPayloadError("word is not an object", job_id, attempt_token)
        word_id = _string(item, "id")
        text = _string(item, "text")
        if not word_id or text is None or text == "":
            raise JobPayloadError("word is invalid", job_id, attempt_token)
        words.append(JobWord(id=word_id, text=text))

    return ClaimedJob(
        job_id=job_id,
        attempt_token=attempt_token,
        lease_seconds=lease_seconds,
        language=language,
        audio=AudioSpec(
            url=url,
            duration_seconds=duration,
            sample_rate=int(sample_rate),
            channels=int(channels),
            max_bytes=int(max_bytes),
        ),
        words=tuple(words),
    )


class AlignerApi:
    """Small signed JSON client with bounded retries.

    Retries cover network failures and 5xx only. 4xx is final. For complete
    and fail, 409/410 additionally means the job is gone; those are returned
    to the caller instead of raised.
    """

    def __init__(
        self,
        base_url: str,
        shared_secret: str,
        *,
        claim_timeout: float = 15.0,
        timeout: float = 30.0,
        max_attempts: int = 3,
        backoff: Sequence[float] = (0.5, 1.0),
        sleep: Callable[[float], None] = time.sleep,
        urlopen: Callable[..., Any] = urllib.request.urlopen,
        now: Callable[[], float] = time.time,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._secret = shared_secret
        self._claim_timeout = claim_timeout
        self._timeout = timeout
        self._max_attempts = max(1, max_attempts)
        self._backoff = tuple(backoff)
        self._sleep = sleep
        self._urlopen = urlopen
        self._now = now

    def claim(self, worker_id: str, model: str) -> ClaimedJob | None:
        body = {"workerId": worker_id, "model": model}
        _status, raw = self._post(CLAIM_PATH, body, timeout=self._claim_timeout)
        try:
            payload = json.loads(raw.decode("utf-8")) if raw else {"job": None}
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise JobPayloadError("claim response is not JSON") from error
        return parse_claim(payload)

    def complete(
        self,
        job_id: str,
        attempt_token: str,
        words: Sequence[WordTiming],
        metrics: Mapping[str, Any],
    ) -> int:
        body = {
            "jobId": job_id,
            "attemptToken": attempt_token,
            "words": [
                {"id": word.id, "start": word.start, "end": word.end}
                for word in words
            ],
            "metrics": dict(metrics),
        }
        return self._post(COMPLETE_PATH, body, allow_gone=True)[0]

    def fail(
        self,
        job_id: str,
        attempt_token: str,
        code: str,
        message: str,
        *,
        timeout: float | None = None,
    ) -> int:
        body = {
            "jobId": job_id,
            "attemptToken": attempt_token,
            "code": code,
            "message": message,
        }
        return self._post(FAIL_PATH, body, allow_gone=True, timeout=timeout)[0]

    def _post(
        self,
        path: str,
        payload: Mapping[str, Any],
        *,
        timeout: float | None = None,
        allow_gone: bool = False,
    ) -> tuple[int, bytes]:
        body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        url = f"{self._base_url}{path}"
        request_timeout = self._timeout if timeout is None else timeout
        attempts = 0
        last_error: Exception | None = None

        while attempts < self._max_attempts:
            attempts += 1
            headers = {
                "Content-Type": "application/json",
                "Accept": "application/json",
                **signing.sign_request(
                    self._secret,
                    "POST",
                    signing.path_of(url),
                    body,
                    now=self._now(),
                ),
            }
            request = urllib.request.Request(url, data=body, method="POST", headers=headers)
            try:
                with self._urlopen(request, timeout=request_timeout) as response:
                    status = int(getattr(response, "status", 200))
                    raw = response.read(_MAX_RESPONSE_BYTES)
                    if status in (409, 410) and allow_gone:
                        return status, raw
                    if 200 <= status < 300:
                        return status, raw
                    if 400 <= status < 500:
                        raise ApiFinalError(status, path)
                    last_error = ApiError(f"HTTP {status} for {path}")
            except urllib.error.HTTPError as error:
                status = int(error.code)
                try:
                    error.read(_MAX_RESPONSE_BYTES)
                except OSError:
                    pass
                if status in (409, 410) and allow_gone:
                    return status, b""
                if 400 <= status < 500:
                    raise ApiFinalError(status, path) from None
                last_error = ApiError(f"HTTP {status} for {path}")
            except (urllib.error.URLError, TimeoutError, socket.timeout, OSError) as error:
                last_error = ApiError(f"network error for {path}: {type(error).__name__}")

            if attempts < self._max_attempts:
                delay = self._backoff[min(attempts - 1, len(self._backoff) - 1)] if self._backoff else 0.0
                self._sleep(max(0.0, delay))

        raise last_error or ApiError(f"request failed for {path}")
