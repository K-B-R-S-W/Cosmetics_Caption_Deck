"""Environment configuration for the aligner worker."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Mapping


class ConfigError(Exception):
    """A required or malformed environment value. Never contains the value."""

    def __init__(self, variable: str, message: str) -> None:
        super().__init__(f"{variable}: {message}")
        self.variable = variable
        self.message = message


@dataclass(frozen=True)
class Config:
    api_base: str
    shared_secret: str = field(repr=False)
    idle_exit_sec: int = 10
    poll_sec: float = 2.0
    data_dir: Path = Path("/tmp/aligner")
    model_dir: Path | None = None
    max_audio_sec: float = 300.0
    job_timeout_sec: int = 900


def _read_int(
    env: Mapping[str, str],
    name: str,
    default: int,
    *,
    minimum: int = 0,
) -> int:
    raw = env.get(name)
    if raw is None or raw == "":
        return default
    try:
        value = int(raw)
    except ValueError as error:
        raise ConfigError(name, "must be an integer") from error
    if value < minimum:
        raise ConfigError(name, f"must be at least {minimum}")
    return value


def _read_float(
    env: Mapping[str, str],
    name: str,
    default: float,
    *,
    minimum: float,
) -> float:
    raw = env.get(name)
    if raw is None or raw == "":
        return default
    try:
        value = float(raw)
    except ValueError as error:
        raise ConfigError(name, "must be a number") from error
    if value < minimum:
        raise ConfigError(name, f"must be at least {minimum}")
    return value


def load_config(env: Mapping[str, str] | None = None) -> Config:
    """Read configuration from the environment.

    Errors name the variable only; secret values are never echoed.
    """

    source: Mapping[str, str] = os.environ if env is None else env

    raw_base = source.get("ALIGNER_API_BASE", "").strip()
    if not raw_base:
        raise ConfigError("ALIGNER_API_BASE", "is required")
    if not (raw_base.startswith("https://") or raw_base.startswith("http://")):
        raise ConfigError("ALIGNER_API_BASE", "must be an http(s) URL")
    api_base = raw_base.rstrip("/")

    shared_secret = source.get("ALIGNER_SHARED_SECRET", "")
    if not shared_secret:
        raise ConfigError("ALIGNER_SHARED_SECRET", "is required")

    idle_exit_sec = _read_int(source, "ALIGNER_IDLE_EXIT_SEC", 10, minimum=0)
    job_timeout_sec = _read_int(source, "ALIGNER_JOB_TIMEOUT_SEC", 900, minimum=1)
    poll_sec = _read_float(source, "ALIGNER_POLL_SEC", 2.0, minimum=0.05)
    max_audio_sec = _read_float(source, "ALIGNER_MAX_AUDIO_SEC", 300.0, minimum=1.0)

    raw_data_dir = source.get("ALIGNER_DATA_DIR", "/tmp/aligner").strip()
    data_dir = Path(raw_data_dir) if raw_data_dir else Path("/tmp/aligner")

    raw_model_dir = source.get("ALIGNER_MODEL_DIR", "").strip()
    model_dir = Path(raw_model_dir) if raw_model_dir else None

    return Config(
        api_base=api_base,
        shared_secret=shared_secret,
        idle_exit_sec=idle_exit_sec,
        poll_sec=poll_sec,
        data_dir=data_dir,
        model_dir=model_dir,
        max_audio_sec=max_audio_sec,
        job_timeout_sec=job_timeout_sec,
    )
