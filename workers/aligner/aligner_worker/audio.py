"""Audio download, format check and duration guard."""

from __future__ import annotations

import subprocess
import urllib.error
import urllib.request
import uuid
import wave
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

TARGET_SAMPLE_RATE = 16_000
TARGET_CHANNELS = 1
_CHUNK_SIZE = 64 * 1024


class AudioError(Exception):
    """A job failure with one of the agreed public codes."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class WavInfo:
    sample_rate: int
    channels: int
    sample_width: int
    frames: int

    @property
    def duration_seconds(self) -> float:
        return self.frames / self.sample_rate if self.sample_rate else 0.0

    @property
    def is_target(self) -> bool:
        return (
            self.sample_rate == TARGET_SAMPLE_RATE
            and self.channels == TARGET_CHANNELS
            and self.sample_width == 2
        )


@dataclass(frozen=True)
class PreparedAudio:
    path: Path
    duration_seconds: float
    size_bytes: int
    converted: bool
    raw_path: Path


def inspect_wav(path: Path | str) -> WavInfo | None:
    try:
        with wave.open(str(path), "rb") as reader:
            return WavInfo(
                sample_rate=reader.getframerate(),
                channels=reader.getnchannels(),
                sample_width=reader.getsampwidth(),
                frames=reader.getnframes(),
            )
    except (wave.Error, EOFError, OSError, ValueError):
        return None


def download(
    url: str,
    dest: Path,
    max_bytes: int,
    *,
    timeout: float = 60.0,
    opener: Callable[..., Any] = urllib.request.urlopen,
) -> int:
    """Stream a signed URL to `dest`, refusing to exceed `max_bytes`."""

    if not url.startswith("https://") and not url.startswith("http://"):
        raise AudioError("audio_download_failed", "audio URL is not http(s)")
    request = urllib.request.Request(url, method="GET")
    total = 0
    try:
        with opener(request, timeout=timeout) as response:
            status = int(getattr(response, "status", 200))
            if 400 <= status < 500:
                raise AudioError("audio_download_failed", "audio URL was rejected")
            if not 200 <= status < 300:
                raise AudioError("audio_download_failed", "audio download failed")

            headers = getattr(response, "headers", None)
            raw_length = headers.get("Content-Length") if headers is not None else None
            if raw_length is not None:
                try:
                    declared = int(raw_length)
                except (TypeError, ValueError):
                    declared = 0
                if declared > max_bytes:
                    raise AudioError("audio_invalid", "audio exceeds the byte cap")

            with open(dest, "wb") as sink:
                while True:
                    chunk = response.read(_CHUNK_SIZE)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > max_bytes:
                        raise AudioError("audio_invalid", "audio exceeds the byte cap")
                    sink.write(chunk)
    except AudioError:
        dest.unlink(missing_ok=True)
        raise
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as error:
        dest.unlink(missing_ok=True)
        raise AudioError(
            "audio_download_failed",
            f"audio download failed ({type(error).__name__})",
        ) from error
    if total == 0:
        dest.unlink(missing_ok=True)
        raise AudioError("audio_download_failed", "audio download was empty")
    return total


def convert_to_wav(
    source: Path,
    dest: Path,
    *,
    ffmpeg: str = "ffmpeg",
    run: Callable[..., Any] = subprocess.run,
) -> None:
    command = [
        ffmpeg,
        "-y",
        "-i",
        str(source),
        "-vn",
        "-ar",
        str(TARGET_SAMPLE_RATE),
        "-ac",
        str(TARGET_CHANNELS),
        "-c:a",
        "pcm_s16le",
        str(dest),
    ]
    try:
        completed = run(command, capture_output=True, check=False)
    except OSError as error:
        raise AudioError(
            "audio_invalid",
            f"ffmpeg is not available ({type(error).__name__})",
        ) from error
    if int(getattr(completed, "returncode", 1)) != 0:
        raise AudioError("audio_invalid", "ffmpeg could not decode the audio")


def prepare_audio(
    url: str,
    data_dir: Path | str,
    *,
    max_bytes: int,
    max_audio_sec: float,
    download_timeout: float = 60.0,
    opener: Callable[..., Any] = urllib.request.urlopen,
    ffmpeg: str = "ffmpeg",
    run: Callable[..., Any] = subprocess.run,
) -> PreparedAudio:
    """Download and normalise one job's audio. Caller must clean up."""

    directory = Path(data_dir)
    directory.mkdir(parents=True, exist_ok=True)
    token = uuid.uuid4().hex
    raw_path = directory / f"audio-{token}.src"
    wav_path = directory / f"audio-{token}.wav"
    size = download(
        url,
        raw_path,
        max_bytes,
        timeout=download_timeout,
        opener=opener,
    )

    info = inspect_wav(raw_path)
    converted = False
    if info is None or not info.is_target:
        try:
            convert_to_wav(raw_path, wav_path, ffmpeg=ffmpeg, run=run)
        except AudioError:
            raw_path.unlink(missing_ok=True)
            wav_path.unlink(missing_ok=True)
            raise
        converted = True
        info = inspect_wav(wav_path)
        if info is None or not info.is_target:
            raw_path.unlink(missing_ok=True)
            wav_path.unlink(missing_ok=True)
            raise AudioError("audio_invalid", "audio is not 16 kHz mono PCM")

    duration = info.duration_seconds
    if duration <= 0:
        raw_path.unlink(missing_ok=True)
        wav_path.unlink(missing_ok=True)
        raise AudioError("audio_invalid", "audio has no samples")
    if duration > max_audio_sec:
        raw_path.unlink(missing_ok=True)
        wav_path.unlink(missing_ok=True)
        raise AudioError("too_long", "audio exceeds the duration limit")

    return PreparedAudio(
        path=wav_path if converted else raw_path,
        duration_seconds=duration,
        size_bytes=size,
        converted=converted,
        raw_path=raw_path,
    )


@contextmanager
def prepared_audio(
    url: str,
    data_dir: Path | str,
    *,
    max_bytes: int,
    max_audio_sec: float,
    download_timeout: float = 60.0,
    opener: Callable[..., Any] = urllib.request.urlopen,
    ffmpeg: str = "ffmpeg",
    run: Callable[..., Any] = subprocess.run,
) -> Iterator[PreparedAudio]:
    """Prepare audio and always delete both temp files on exit."""

    prepared: PreparedAudio | None = None
    try:
        prepared = prepare_audio(
            url,
            data_dir,
            max_bytes=max_bytes,
            max_audio_sec=max_audio_sec,
            download_timeout=download_timeout,
            opener=opener,
            ffmpeg=ffmpeg,
            run=run,
        )
        yield prepared
    finally:
        if prepared is not None:
            prepared.path.unlink(missing_ok=True)
            if prepared.raw_path != prepared.path:
                prepared.raw_path.unlink(missing_ok=True)
