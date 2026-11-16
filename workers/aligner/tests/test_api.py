import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from aligner_worker.api import (
    AlignerApi,
    ApiFinalError,
    JobPayloadError,
    parse_claim,
)
from aligner_worker.signing import compute_signature

SECRET = "api-test-secret-1234567890"
JOB = {
    "jobId": "018f3a6e-6f0e-7c3a-9d10-2b7f4b8a1c22",
    "attemptToken": "tok_7f3a",
    "leaseSeconds": 900,
    "language": "sin",
    "audio": {
        "url": "https://storage.example.com/signed.wav",
        "durationSeconds": 12.5,
        "sampleRate": 16000,
        "channels": 1,
        "maxBytes": 52428800,
    },
    "words": [
        {"id": "c1w1", "text": "The"},
        {"id": "c1w2", "text": "Ordinary"},
    ],
}


class StubServer:
    def __init__(self) -> None:
        self.requests = []
        self.responses = []
        self.verified = True
        self.signature_failures = []
        server = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                length = int(self.headers.get("Content-Length", "0"))
                body = self.rfile.read(length)
                timestamp = self.headers.get("X-Aligner-Timestamp")
                signature = self.headers.get("X-Aligner-Signature")
                expected = compute_signature(SECRET, timestamp, "POST", self.path, body)
                if signature != expected:
                    server.verified = False
                    server.signature_failures.append(self.path)
                    self.send_response(401)
                    self.end_headers()
                    return
                server.requests.append(
                    {
                        "path": self.path,
                        "body": json.loads(body.decode("utf-8")),
                        "signature": signature,
                        "timestamp": timestamp,
                    }
                )
                status, payload = server.responses.pop(0) if server.responses else (200, b"{}")
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    @property
    def base_url(self):
        host, port = self.httpd.server_address
        return f"http://{host}:{port}"

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=5)


@pytest.fixture
def stub():
    server = StubServer()
    try:
        yield server
    finally:
        server.close()


def api_for(stub, **kwargs):
    return AlignerApi(
        stub.base_url,
        SECRET,
        sleep=lambda _seconds: None,
        **kwargs,
    )


def test_claim_null(stub):
    stub.responses.append((200, b'{"job": null}'))
    api = api_for(stub)
    assert api.claim("machine-1", "repo@sha") is None
    assert len(stub.requests) == 1
    assert stub.requests[0]["path"] == "/api/internal/aligner/claim"
    assert stub.requests[0]["body"] == {"workerId": "machine-1", "model": "repo@sha"}
    assert stub.verified


def test_claim_job_is_parsed(stub):
    stub.responses.append((200, json.dumps({"job": JOB}).encode()))
    job = api_for(stub).claim("machine-1", "repo@sha")
    assert job is not None
    assert job.job_id == JOB["jobId"]
    assert job.attempt_token == "tok_7f3a"
    assert job.language == "sin"
    assert job.audio.duration_seconds == 12.5
    assert job.audio.max_bytes == 52428800
    assert [word.id for word in job.words] == ["c1w1", "c1w2"]
    assert [word.text for word in job.words] == ["The", "Ordinary"]
    assert stub.verified


def test_5xx_is_retried_then_succeeds(stub):
    stub.responses.append((503, b'{"error":"busy"}'))
    stub.responses.append((200, json.dumps({"job": JOB}).encode()))
    job = api_for(stub).claim("machine-1", "repo@sha")
    assert job is not None
    assert len(stub.requests) == 2
    assert stub.verified


def test_5xx_exhausts_attempts(stub):
    for _ in range(3):
        stub.responses.append((503, b"{}"))
    with pytest.raises(Exception) as error:
        api_for(stub).claim("machine-1", "repo@sha")
    assert "HTTP 503" in str(error.value)
    assert len(stub.requests) == 3
    assert stub.verified


def test_401_is_final_and_not_retried(stub):
    stub.responses.append((401, b'{"error":"unauthorized"}'))
    with pytest.raises(ApiFinalError) as error:
        api_for(stub).claim("machine-1", "repo@sha")
    assert error.value.status == 401
    assert len(stub.requests) == 1


def test_complete_signs_and_returns_status(stub):
    stub.responses.append((200, b"{}"))
    api = api_for(stub)
    status = api.complete(
        JOB["jobId"],
        "tok_7f3a",
        [
            type("W", (), {"id": "c1w1", "start": 0.1, "end": 0.2})(),
            type("W", (), {"id": "c1w2", "start": 0.2, "end": 0.4})(),
        ],
        {"audioSec": 12.5},
    )
    assert status == 200
    request = stub.requests[0]
    assert request["path"] == "/api/internal/aligner/complete"
    assert request["body"]["jobId"] == JOB["jobId"]
    assert request["body"]["words"][1] == {"id": "c1w2", "start": 0.2, "end": 0.4}
    assert request["body"]["metrics"] == {"audioSec": 12.5}
    assert stub.verified


def test_complete_409_is_returned_not_raised(stub):
    stub.responses.append((409, b'{"error":"gone"}'))
    status = api_for(stub).complete(JOB["jobId"], "tok", [], {})
    assert status == 409
    assert len(stub.requests) == 1
    assert stub.verified


def test_fail_409_is_returned_not_raised(stub):
    stub.responses.append((410, b"{}"))
    status = api_for(stub).fail(JOB["jobId"], "tok", "audio_invalid", "audio is invalid")
    assert status == 410
    assert stub.requests[0]["body"]["code"] == "audio_invalid"
    assert stub.verified


def test_fail_422_is_final(stub):
    stub.responses.append((422, b"{}"))
    with pytest.raises(ApiFinalError):
        api_for(stub).fail(JOB["jobId"], "tok", "internal", "failed")
    assert len(stub.requests) == 1


@pytest.mark.parametrize(
    "mutate",
    [
        lambda job: job.pop("jobId"),
        lambda job: job.pop("attemptToken"),
        lambda job: job.pop("audio"),
        lambda job: job["audio"].update({"url": "file:///etc/passwd"}),
        lambda job: job["audio"].update({"durationSeconds": 0}),
        lambda job: job["audio"].update({"maxBytes": 0}),
        lambda job: job.update({"words": []}),
        lambda job: job["words"][0].pop("id"),
        lambda job: job["words"][0].update({"text": ""}),
    ],
)
def test_malformed_claim_is_rejected(mutate):
    job = json.loads(json.dumps(JOB))
    mutate(job)
    with pytest.raises(JobPayloadError):
        parse_claim({"job": job})


def test_claim_body_is_not_an_object():
    with pytest.raises(JobPayloadError):
        parse_claim([])
