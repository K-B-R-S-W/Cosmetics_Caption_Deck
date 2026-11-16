from pathlib import Path

import pytest

from aligner_worker.config import ConfigError, load_config

REQUIRED = {
    "ALIGNER_API_BASE": "https://captions.example.com/",
    "ALIGNER_SHARED_SECRET": "super-secret-value-never-print-me",
}


def test_missing_base_is_named_without_secret():
    env = {"ALIGNER_SHARED_SECRET": "super-secret-value-never-print-me"}
    with pytest.raises(ConfigError) as error:
        load_config(env)
    assert error.value.variable == "ALIGNER_API_BASE"
    assert "super-secret-value-never-print-me" not in str(error.value)


def test_missing_secret_is_named():
    with pytest.raises(ConfigError) as error:
        load_config({"ALIGNER_API_BASE": "https://x.example"})
    assert error.value.variable == "ALIGNER_SHARED_SECRET"


def test_defaults_and_trimming():
    config = load_config(REQUIRED)
    assert config.api_base == "https://captions.example.com"
    assert config.idle_exit_sec == 10
    assert config.poll_sec == 2.0
    assert config.data_dir == Path("/tmp/aligner")
    assert config.model_dir is None
    assert config.max_audio_sec == 300.0
    assert config.job_timeout_sec == 900


def test_repr_never_contains_secret():
    config = load_config(REQUIRED)
    assert "super-secret-value-never-print-me" not in repr(config)
    assert "super-secret-value-never-print-me" not in str(config)


def test_overrides():
    env = {
        **REQUIRED,
        "ALIGNER_IDLE_EXIT_SEC": "3",
        "ALIGNER_POLL_SEC": "0.5",
        "ALIGNER_DATA_DIR": "C:/tmp/aligner",
        "ALIGNER_MODEL_DIR": "C:/models/aligner",
        "ALIGNER_MAX_AUDIO_SEC": "120",
        "ALIGNER_JOB_TIMEOUT_SEC": "60",
    }
    config = load_config(env)
    assert config.idle_exit_sec == 3
    assert config.poll_sec == 0.5
    assert config.data_dir == Path("C:/tmp/aligner")
    assert config.model_dir == Path("C:/models/aligner")
    assert config.max_audio_sec == 120.0
    assert config.job_timeout_sec == 60


@pytest.mark.parametrize(
    "name,value",
    [
        ("ALIGNER_IDLE_EXIT_SEC", "later"),
        ("ALIGNER_IDLE_EXIT_SEC", "-1"),
        ("ALIGNER_POLL_SEC", "0"),
        ("ALIGNER_MAX_AUDIO_SEC", "0"),
        ("ALIGNER_JOB_TIMEOUT_SEC", "0"),
    ],
)
def test_invalid_numbers_are_named(name, value):
    env = {**REQUIRED, name: value}
    with pytest.raises(ConfigError) as error:
        load_config(env)
    assert error.value.variable == name


def test_base_must_be_http():
    with pytest.raises(ConfigError) as error:
        load_config({**REQUIRED, "ALIGNER_API_BASE": "captions.example.com"})
    assert error.value.variable == "ALIGNER_API_BASE"
