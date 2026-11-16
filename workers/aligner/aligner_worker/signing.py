"""HMAC request signing shared with the Vercel app.

signature = HMAC_SHA256(
    secret,
    "v1:" + timestamp + ":" + METHOD + ":" + path + ":" + sha256hex(raw_body),
)

`path` is the URL path only: no host, no query.
"""

from __future__ import annotations

import hashlib
import hmac
import time
from collections.abc import Mapping
from urllib.parse import urlsplit

TIMESTAMP_HEADER = "X-Aligner-Timestamp"
SIGNATURE_HEADER = "X-Aligner-Signature"
MAX_SKEW_SECONDS = 300
SIGNATURE_VERSION = "v1"


class SignatureError(Exception):
    """Verification failed. The message is a fixed reason, never a secret."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def sha256_hex(body: bytes) -> str:
    if not isinstance(body, (bytes, bytearray)):
        raise TypeError("body must be bytes")
    return hashlib.sha256(bytes(body)).hexdigest()


def path_of(url: str) -> str:
    """Return the URL path only, dropping host and query."""

    path = urlsplit(url).path
    return path if path.startswith("/") else f"/{path}"


def canonical_payload(
    timestamp: int | str,
    method: str,
    path: str,
    body: bytes,
) -> bytes:
    return (
        f"{SIGNATURE_VERSION}:{timestamp}:{method.upper()}:{path}:{sha256_hex(body)}"
    ).encode("utf-8")


def compute_signature(
    secret: str | bytes,
    timestamp: int | str,
    method: str,
    path: str,
    body: bytes,
) -> str:
    key = secret.encode("utf-8") if isinstance(secret, str) else secret
    digest = hmac.new(key, canonical_payload(timestamp, method, path, body), hashlib.sha256)
    return digest.hexdigest()


def sign_request(
    secret: str | bytes,
    method: str,
    path: str,
    body: bytes,
    *,
    timestamp: int | None = None,
    now: float | None = None,
) -> dict[str, str]:
    if timestamp is None:
        timestamp = int(now if now is not None else time.time())
    return {
        TIMESTAMP_HEADER: str(timestamp),
        SIGNATURE_HEADER: compute_signature(secret, timestamp, method, path, body),
    }


def _header(headers: Mapping[str, str], name: str) -> str | None:
    for key, value in headers.items():
        if key.lower() == name.lower():
            return value
    return None


def verify_signature(
    secret: str | bytes,
    timestamp: int | str,
    method: str,
    path: str,
    body: bytes,
    signature: str,
) -> bool:
    expected = compute_signature(secret, timestamp, method, path, body)
    received = signature.strip().lower()
    return hmac.compare_digest(expected, received)


def verify_request(
    secret: str | bytes,
    method: str,
    path: str,
    body: bytes,
    headers: Mapping[str, str],
    *,
    now: float | None = None,
    max_skew_seconds: int = MAX_SKEW_SECONDS,
) -> None:
    """Raise SignatureError unless the request is authentic and fresh."""

    raw_timestamp = _header(headers, TIMESTAMP_HEADER)
    signature = _header(headers, SIGNATURE_HEADER)
    if not raw_timestamp or not signature:
        raise SignatureError("missing_signature_headers")
    try:
        timestamp = int(raw_timestamp)
    except ValueError as error:
        raise SignatureError("invalid_timestamp") from error

    current = int(now if now is not None else time.time())
    if abs(current - timestamp) > max_skew_seconds:
        raise SignatureError("timestamp_out_of_range")
    if len(signature) != 64 or any(char not in "0123456789abcdefABCDEF" for char in signature):
        raise SignatureError("invalid_signature_format")
    if not verify_signature(secret, timestamp, method, path, body, signature):
        raise SignatureError("signature_mismatch")


def sign_headers_for_url(
    secret: str | bytes,
    method: str,
    url: str,
    body: bytes,
    *,
    timestamp: int | None = None,
    now: float | None = None,
) -> dict[str, str]:
    return sign_request(
        secret,
        method,
        path_of(url),
        body,
        timestamp=timestamp,
        now=now,
    )
