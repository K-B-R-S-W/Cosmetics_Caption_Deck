"""Pinned model identity shared by the worker, bench and image build."""

MODEL_REPO = "MahmoudAshraf/mms-300m-1130-forced-aligner"
MODEL_REVISION = "49402e9577b1158620820667c218cd494cc44486"
MODEL_ID = f"{MODEL_REPO}@{MODEL_REVISION}"
DEFAULT_LANGUAGE = "sin"

FAIL_CODES = frozenset(
    {
        "audio_download_failed",
        "audio_invalid",
        "too_long",
        "alignment_failed",
        "validation_failed",
        "timeout",
        "oom",
        "internal",
    }
)
