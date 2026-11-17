import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FLY = tomllib.loads((ROOT / "fly.toml").read_text(encoding="utf-8"))
DOCKERFILE = (ROOT / "Dockerfile").read_text(encoding="utf-8")
DOCKERIGNORE = [
    line.strip()
    for line in (ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines()
    if line.strip() and not line.strip().startswith("#")
]

SECRET_NAME = re.compile(r"(SECRET|TOKEN|PASSWORD|API[_-]?KEY|PRIVATE[_-]?KEY)", re.IGNORECASE)


def test_app_name_matches_vercel_env_contract():
    assert FLY["app"] == "caption-deck-aligner"


def test_restart_policy_is_never():
    restarts = FLY.get("restart", [])
    assert restarts, "fly.toml must declare [[restart]]"
    assert all(entry.get("policy") == "never" for entry in restarts)


def test_no_services_or_http_service_or_autostop():
    assert "http_service" not in FLY
    assert FLY.get("services", []) == []
    assert "auto_stop_machines" not in FLY
    assert "auto_start_machines" not in FLY
    assert "min_machines_running" not in FLY


def test_machine_size_matches_measured_owner_decision():
    vms = FLY.get("vm", [])
    assert vms, "fly.toml must declare [[vm]]"
    assert vms[0]["size"] == "performance-2x"
    assert vms[0]["memory"] == "4gb"


def test_no_secret_looking_keys_in_env():
    env = FLY.get("env", {})
    assert env, "fly.toml should set non-secret runtime settings"
    for name, value in env.items():
        assert not SECRET_NAME.search(name), name
        assert "Bearer" not in str(value)
        assert "BEGIN PRIVATE KEY" not in str(value)


def test_kill_signal_and_timeout_are_present():
    assert FLY.get("kill_signal") == "SIGTERM"
    assert FLY.get("kill_timeout") == "30s"


def test_worker_process_runs_the_runner_module():
    assert FLY["processes"]["worker"] == "python -m aligner_worker.runner"


def test_dockerfile_has_no_secret_arg_or_env():
    for line in DOCKERFILE.splitlines():
        match = re.match(r"\s*(ARG|ENV)\s+([A-Za-z_][A-Za-z0-9_]*)", line)
        if match:
            assert not SECRET_NAME.search(match.group(2)), line
    assert "ALIGNER_SHARED_SECRET" not in DOCKERFILE
    assert "Bearer" not in DOCKERFILE


def test_dockerfile_is_multistage_python_313_and_bakes_model():
    assert DOCKERFILE.count("FROM python:3.13-slim-bookworm") == 2
    assert "snapshot_download" in DOCKERFILE
    assert 'revision="${MODEL_REVISION}"' in DOCKERFILE
    assert "49402e9577b1158620820667c218cd494cc44486" in DOCKERFILE
    assert "model_path=\"/opt/model\"" in DOCKERFILE
    assert DOCKERFILE.index("HF_HUB_OFFLINE=1") > DOCKERFILE.index("snapshot_download")
    assert "python -m aligner_worker.runner" in DOCKERFILE


def test_dockerfile_does_not_bake_the_duplicate_weights():
    assert '"pytorch_model.bin"' not in DOCKERFILE


def test_dockerignore_excludes_tests_and_media():
    assert "tests/" in DOCKERIGNORE
    for pattern in (".env", "*.wav", "*.mp3", "*.mp4", "*.m4a"):
        assert pattern in DOCKERIGNORE, pattern
    assert "aligner_worker/" not in DOCKERIGNORE
    assert "requirements.txt" not in DOCKERIGNORE
