import io
import json
import sys
import threading
from contextlib import contextmanager
from pathlib import Path

import pytest

from aligner_worker.align import BackendResult, RawWord
from aligner_worker.api import AudioSpec, ClaimedJob, JobPayloadError, JobWord
from aligner_worker.config import Config
from aligner_worker.runner import PreparedLike, Worker, main

SECRET = "runner-test-secret"


class FakeClock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds


class FakeApi:
    def __init__(self, claims) -> None:
        self.claims = list(claims)
        self.claim_calls = 0
        self.completed = []
        self.failed = []
        self.events = []

    def claim(self, worker_id, model):
        self.claim_calls += 1
        self.events.append("claim")
        item = self.claims.pop(0) if self.claims else None
        if isinstance(item, BaseException):
            raise item
        return item

    def complete(self, job_id, attempt_token, words, metrics):
        self.events.append("complete")
        self.completed.append((job_id, attempt_token, words, metrics))
        return 200

    def fail(self, job_id, attempt_token, code, message, *, timeout=None):
        self.events.append("fail")
        self.failed.append((job_id, attempt_token, code, message, timeout))
        return 200


class FakeModel:
    def __init__(self, backend, events) -> None:
        self._backend = backend
        self._events = events
        self.started = False

    def start(self):
        self.started = True
        self._events.append("model_start")

    def wait(self, timeout=None):
        return True

    def backend(self):
        return self._backend


class FakeBackend:
    def __init__(self, *, fail_first=False) -> None:
        self.calls = 0
        self.fail_first = fail_first

    def align(self, audio_path, words, language):
        self.calls += 1
        if self.fail_first and self.calls == 1:
            raise RuntimeError("boom")
        return BackendResult(
            words=[
                RawWord(text=word, start=index * 0.5, end=index * 0.5 + 0.4)
                for index, word in enumerate(words)
            ],
            emission_sec=1.25,
            align_sec=0.01,
        )


@contextmanager
def fake_prepare(url, data_dir, *, max_bytes, max_audio_sec):
    assert url.startswith("https://")
    assert max_bytes > 0
    assert max_audio_sec > 0
    yield PreparedLike(path=Path("fake-audio.wav"), duration_seconds=12.5)


def make_job(job_id="job-1", words=(("w1", "one"), ("w2", "two"))):
    return ClaimedJob(
        job_id=job_id,
        attempt_token=f"token-{job_id}",
        lease_seconds=900,
        language="sin",
        audio=AudioSpec(
            url="https://storage.example.com/audio.wav",
            duration_seconds=12.5,
            sample_rate=16000,
            channels=1,
            max_bytes=1024,
        ),
        words=tuple(JobWord(id=word_id, text=text) for word_id, text in words),
    )


def make_worker(api, model, clock, *, log=None, **kwargs):
    config = Config(
        api_base="https://app.example.com",
        shared_secret=SECRET,
        idle_exit_sec=10,
        poll_sec=2.0,
        data_dir=Path("unused"),
        job_timeout_sec=900,
    )
    return Worker(
        config,
        api=api,
        model=model,
        clock=clock,
        sleep=clock.sleep,
        prepare=fake_prepare,
        rss=lambda: 123.4,
        log_stream=log,
        worker_id="machine-test",
        **kwargs,
    )


def test_two_jobs_then_idle_exit_and_model_starts_first():
    clock = FakeClock()
    api = FakeApi([make_job("job-1"), make_job("job-2"), None, None, None, None, None, None])
    backend = FakeBackend()
    model = FakeModel(backend, api.events)
    worker = make_worker(api, model, clock)

    assert worker.run() == 0
    assert model.started
    assert api.events[0] == "model_start"
    assert [call[0] for call in api.completed] == ["job-1", "job-2"]
    assert api.claim_calls >= 3
    assert all(call[3]["model"].startswith("MahmoudAshraf/") for call in api.completed)


def test_complete_metrics_and_word_mapping():
    clock = FakeClock()
    api = FakeApi([make_job(), None, None, None, None, None])
    model = FakeModel(FakeBackend(), api.events)
    worker = make_worker(api, model, clock)

    assert worker.run() == 0
    job_id, token, words, metrics = api.completed[0]
    assert job_id == "job-1"
    assert token == "token-job-1"
    assert [word.id for word in words] == ["w1", "w2"]
    assert words[0].start == 0.0
    assert metrics["audioSec"] == 12.5
    assert metrics["downloadSec"] == 0.0
    assert metrics["modelWaitSec"] == 0.0
    assert metrics["emissionSec"] == 1.25
    assert metrics["alignSec"] == 0.01
    assert metrics["peakRssMb"] == 123.4
    assert metrics["threads"] >= 1
    assert metrics["tailStretched"] is False
    assert metrics["model"].endswith("@49402e9577b1158620820667c218cd494cc44486")


def test_failing_job_posts_fail_and_continues():
    clock = FakeClock()
    api = FakeApi([make_job("job-1"), make_job("job-2"), None, None, None, None, None])
    model = FakeModel(FakeBackend(fail_first=True), api.events)
    worker = make_worker(api, model, clock)

    assert worker.run() == 0
    assert api.failed[0][0] == "job-1"
    assert api.failed[0][2] == "alignment_failed"
    assert [call[0] for call in api.completed] == ["job-2"]


def test_audio_error_maps_to_public_code():
    clock = FakeClock()
    api = FakeApi([make_job(), None, None, None, None, None])
    model = FakeModel(FakeBackend(), api.events)
    worker = make_worker(api, model, clock)

    @contextmanager
    def failing_prepare(url, data_dir, *, max_bytes, max_audio_sec):
        from aligner_worker.audio import AudioError

        raise AudioError("too_long", "audio exceeds the duration limit")
        yield

    worker.prepare = failing_prepare
    assert worker.run() == 0
    assert api.failed[0][2] == "too_long"
    assert api.completed == []


def test_watchdog_posts_timeout_and_exits_3():
    clock = FakeClock()
    api = FakeApi([])
    exits = []
    worker = make_worker(
        api,
        FakeModel(FakeBackend(), api.events),
        clock,
        exit_fn=exits.append,
    )
    job = make_job()
    finished = threading.Event()
    worker._watchdog_fire(job, finished)
    assert exits == [3]
    assert api.failed[0][2] == "timeout"
    assert api.failed[0][4] == 5.0


def test_watchdog_is_silent_after_finish():
    clock = FakeClock()
    api = FakeApi([])
    exits = []
    worker = make_worker(
        api,
        FakeModel(FakeBackend(), api.events),
        clock,
        exit_fn=exits.append,
    )
    finished = threading.Event()
    finished.set()
    worker._watchdog_fire(make_job(), finished)
    assert exits == []
    assert api.failed == []


def test_injected_stop_flag_exits_without_claiming():
    clock = FakeClock()
    api = FakeApi([])
    stop = threading.Event()
    stop.set()
    model = FakeModel(FakeBackend(), api.events)
    worker = make_worker(api, model, clock, stop_event=stop)

    assert worker.run() == 0
    assert api.claim_calls == 0
    assert model.started


def test_invalid_claim_posts_validation_failure():
    clock = FakeClock()
    api = FakeApi(
        [
            JobPayloadError("bad payload", job_id="job-x", attempt_token="token-x"),
            None,
            None,
            None,
            None,
            None,
        ]
    )
    worker = make_worker(api, FakeModel(FakeBackend(), api.events), clock)
    assert worker.run() == 0
    assert api.failed[0][0] == "job-x"
    assert api.failed[0][2] == "validation_failed"


def test_log_line_has_no_text_or_url():
    clock = FakeClock()
    api = FakeApi([make_job(), None, None, None, None, None])
    stream = io.StringIO()
    worker = make_worker(api, FakeModel(FakeBackend(), api.events), clock, log=stream)
    assert worker.run() == 0
    records = [json.loads(line) for line in stream.getvalue().splitlines() if line.strip()]
    jobs = [record for record in records if record["event"] == "job"]
    assert len(jobs) == 1
    assert jobs[0]["jobId"] == "job-1"
    assert jobs[0]["wordCount"] == 2
    assert jobs[0]["outcome"] == "completed"
    output = stream.getvalue()
    assert "https://" not in output
    assert '"one"' not in output
    assert SECRET not in output


def test_missing_configuration_exits_2(monkeypatch, capsys):
    monkeypatch.delenv("ALIGNER_API_BASE", raising=False)
    monkeypatch.delenv("ALIGNER_SHARED_SECRET", raising=False)
    assert main() == 2
    captured = capsys.readouterr()
    assert "ALIGNER_API_BASE" in captured.err


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX signal delivery is not available on Windows")
def test_real_sigterm_sets_stop_flag():
    clock = FakeClock()
    api = FakeApi([])
    stop = threading.Event()
    worker = make_worker(api, FakeModel(FakeBackend(), api.events), clock, stop_event=stop)
    assert worker.install_signal_handlers() is True
    import os
    import signal

    os.kill(os.getpid(), signal.SIGTERM)
    for _ in range(100):
        if stop.is_set():
            break
        threading.Event().wait(0.01)
    assert stop.is_set()
