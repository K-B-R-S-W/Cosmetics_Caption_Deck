import io
import wave
from pathlib import Path

import pytest

from aligner_worker.audio import (
    AudioError,
    inspect_wav,
    prepare_audio,
    prepared_audio,
)


def wav_bytes(seconds: float, rate: int = 16_000, channels: int = 1) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as writer:
        writer.setnchannels(channels)
        writer.setsampwidth(2)
        writer.setframerate(rate)
        writer.writeframes(b"\x00\x00" * int(rate * seconds) * channels)
    return buffer.getvalue()


class FakeResponse:
    def __init__(self, payload: bytes, status: int = 200) -> None:
        self._stream = io.BytesIO(payload)
        self.status = status
        self.headers = {"Content-Length": str(len(payload))}

    def read(self, size: int = -1) -> bytes:
        return self._stream.read(size)

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def fake_opener(payload: bytes):
    def opener(request, timeout=None):
        return FakeResponse(payload)

    return opener


def write_wav(path: Path, seconds: float, rate: int = 16_000, channels: int = 1) -> None:
    path.write_bytes(wav_bytes(seconds, rate, channels))


def test_inspect_wav_reads_target_and_rejects_non_wav(tmp_path):
    path = tmp_path / "a.wav"
    write_wav(path, 1.0)
    info = inspect_wav(path)
    assert info is not None
    assert info.is_target
    assert info.duration_seconds == pytest.approx(1.0)

    junk = tmp_path / "b.bin"
    junk.write_bytes(b"not a wav")
    assert inspect_wav(junk) is None


def test_download_cap_removes_partial_file(tmp_path):
    dest = tmp_path / "audio.src"
    payload = wav_bytes(1.0)
    with pytest.raises(AudioError) as error:
        prepare_audio(
            "https://example.com/audio.wav",
            tmp_path,
            max_bytes=len(payload) - 1,
            max_audio_sec=300,
            opener=fake_opener(payload),
        )
    assert error.value.code == "audio_invalid"
    assert not dest.exists()
    assert list(tmp_path.iterdir()) == []


def test_correct_wav_needs_no_conversion_and_cleans_up(tmp_path):
    payload = wav_bytes(2.0)
    calls = []

    def must_not_run(command, **kwargs):
        calls.append(command)
        raise AssertionError("ffmpeg should not run for a target WAV")

    with prepared_audio(
        "https://example.com/audio.wav",
        tmp_path,
        max_bytes=len(payload),
        max_audio_sec=10,
        opener=fake_opener(payload),
        run=must_not_run,
    ) as prepared:
        assert prepared.duration_seconds == pytest.approx(2.0)
        assert prepared.converted is False
        assert prepared.path.exists()
        assert not calls
        inside = prepared.path

    assert not inside.exists()
    assert list(tmp_path.iterdir()) == []


def test_wrong_rate_is_converted_with_ffmpeg(tmp_path):
    payload = wav_bytes(1.5, rate=8_000)
    commands = []

    def fake_run(command, capture_output=True, check=False):
        commands.append(command)
        write_wav(Path(command[-1]), 1.5)

        class Completed:
            returncode = 0

        return Completed()

    with prepared_audio(
        "https://example.com/audio.wav",
        tmp_path,
        max_bytes=len(payload),
        max_audio_sec=10,
        opener=fake_opener(payload),
        ffmpeg="ffmpeg",
        run=fake_run,
    ) as prepared:
        assert prepared.converted is True
        assert prepared.duration_seconds == pytest.approx(1.5)
        assert prepared.path.suffix == ".wav"

    assert len(commands) == 1
    command = commands[0]
    assert command[0] == "ffmpeg"
    assert command[command.index("-ar") + 1] == "16000"
    assert command[command.index("-ac") + 1] == "1"
    assert list(tmp_path.iterdir()) == []


def test_ffmpeg_failure_is_audio_invalid(tmp_path):
    payload = wav_bytes(1.0, rate=44_100)

    def failing_run(command, capture_output=True, check=False):
        class Completed:
            returncode = 1

        return Completed()

    with pytest.raises(AudioError) as error:
        prepare_audio(
            "https://example.com/audio.wav",
            tmp_path,
            max_bytes=len(payload),
            max_audio_sec=10,
            opener=fake_opener(payload),
            run=failing_run,
        )
    assert error.value.code == "audio_invalid"
    assert list(tmp_path.iterdir()) == []


def test_duration_cap_is_too_long_and_cleans_up(tmp_path):
    payload = wav_bytes(2.0)
    with pytest.raises(AudioError) as error:
        prepare_audio(
            "https://example.com/audio.wav",
            tmp_path,
            max_bytes=len(payload),
            max_audio_sec=1.0,
            opener=fake_opener(payload),
        )
    assert error.value.code == "too_long"
    assert list(tmp_path.iterdir()) == []


def test_download_network_failure_code(tmp_path):
    def failing_opener(request, timeout=None):
        raise OSError("boom")

    with pytest.raises(AudioError) as error:
        prepare_audio(
            "https://example.com/audio.wav",
            tmp_path,
            max_bytes=1024,
            max_audio_sec=10,
            opener=failing_opener,
        )
    assert error.value.code == "audio_download_failed"
    assert list(tmp_path.iterdir()) == []
