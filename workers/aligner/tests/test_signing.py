import json
from pathlib import Path

import pytest

from aligner_worker.signing import (
    MAX_SKEW_SECONDS,
    SignatureError,
    compute_signature,
    path_of,
    sign_request,
    verify_request,
    verify_signature,
)

FIXTURES = Path(__file__).parent / "fixtures"


def load_vectors():
    with open(FIXTURES / "signing_vectors.json", encoding="utf-8-sig") as handle:
        return json.load(handle)


def test_fixed_vectors_match():
    fixture = load_vectors()
    assert fixture["maxSkewSeconds"] == MAX_SKEW_SECONDS
    for vector in fixture["vectors"]:
        signature = compute_signature(
            fixture["secret"],
            vector["timestamp"],
            vector["method"],
            vector["path"],
            vector["body"].encode("utf-8"),
        )
        assert signature == vector["expectedSignature"], vector["name"]
        headers = sign_request(
            fixture["secret"],
            vector["method"],
            vector["path"],
            vector["body"].encode("utf-8"),
            timestamp=vector["timestamp"],
        )
        assert headers["X-Aligner-Timestamp"] == str(vector["timestamp"])
        assert headers["X-Aligner-Signature"] == vector["expectedSignature"]
        verify_request(
            fixture["secret"],
            vector["method"],
            vector["path"],
            vector["body"].encode("utf-8"),
            headers,
            now=vector["timestamp"],
        )


def test_signature_is_lowercase_hex():
    signature = compute_signature("secret", 1, "POST", "/x", b"{}")
    assert signature == signature.lower()
    assert len(signature) == 64
    int(signature, 16)


def test_path_drops_host_and_query():
    assert path_of("https://example.com/api/aligner/claim?token=secret") == "/api/aligner/claim"
    assert path_of("https://example.com") == "/"


@pytest.mark.parametrize("skew", [301, -301, 400, -400])
def test_skew_rejection(skew):
    headers = sign_request("secret", "POST", "/x", b"{}", timestamp=1_000_000)
    with pytest.raises(SignatureError) as error:
        verify_request(
            "secret",
            "POST",
            "/x",
            b"{}",
            headers,
            now=1_000_000 + skew,
        )
    assert error.value.reason == "timestamp_out_of_range"


def test_skew_boundary_is_accepted():
    headers = sign_request("secret", "POST", "/x", b"{}", timestamp=1_000_000)
    verify_request("secret", "POST", "/x", b"{}", headers, now=1_000_300)


@pytest.mark.parametrize(
    "method,path,body",
    [
        ("GET", "/x", b"{}"),
        ("POST", "/y", b"{}"),
        ("POST", "/x", b'{"a":1}'),
    ],
)
def test_tampering_is_rejected(method, path, body):
    headers = sign_request("secret", "POST", "/x", b"{}", timestamp=2_000_000)
    with pytest.raises(SignatureError) as error:
        verify_request(
            "other-secret",
            method,
            path,
            body,
            headers,
            now=2_000_000,
        )
    assert error.value.reason == "signature_mismatch"


def test_missing_and_malformed_headers():
    with pytest.raises(SignatureError) as missing:
        verify_request("secret", "POST", "/x", b"{}", {}, now=1)
    assert missing.value.reason == "missing_signature_headers"

    with pytest.raises(SignatureError) as bad_timestamp:
        verify_request(
            "secret",
            "POST",
            "/x",
            b"{}",
            {"X-Aligner-Timestamp": "soon", "X-Aligner-Signature": "0" * 64},
            now=1,
        )
    assert bad_timestamp.value.reason == "invalid_timestamp"

    with pytest.raises(SignatureError) as bad_format:
        verify_request(
            "secret",
            "POST",
            "/x",
            b"{}",
            {"X-Aligner-Timestamp": "1", "X-Aligner-Signature": "zz"},
            now=1,
        )
    assert bad_format.value.reason == "invalid_signature_format"


def test_verify_signature_accepts_uppercase_hex():
    signature = compute_signature("secret", 5, "POST", "/x", b"{}")
    assert verify_signature("secret", 5, "POST", "/x", b"{}", signature.upper())
