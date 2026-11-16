import json
import math
import os
from pathlib import Path

import pytest

from aligner_worker.align import align_words

FIXTURE = Path(__file__).parent / "fixtures" / "golden_words.json"
GOLDEN_AUDIO = os.environ.get("ALIGNER_GOLDEN_AUDIO")
THRESHOLD_MAX = 0.08
THRESHOLD_WITHIN = 0.04
MIN_WITHIN_FRACTION = 0.95


@pytest.mark.skipif(
    not GOLDEN_AUDIO,
    reason="ALIGNER_GOLDEN_AUDIO is not set; this test needs the sample audio and the model",
)
def test_golden_alignment_against_owner_result():
    audio_path = Path(GOLDEN_AUDIO)
    if not audio_path.exists():
        pytest.skip(f"golden audio not found: {audio_path}")

    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    expected = fixture["words"]
    model_dir = os.environ.get("ALIGNER_MODEL_DIR") or None

    from aligner_worker.model import load_backend

    backend = load_backend(model_dir)
    outcome = align_words(
        backend,
        str(audio_path),
        [f"g{index}" for index in range(len(expected))],
        [word["text"] for word in expected],
        float(fixture["audio_duration_s"]),
        language=fixture["language"],
    )

    assert len(outcome.words) == len(expected)
    diffs = []
    for actual, wanted in zip(outcome.words, expected):
        start_diff = abs(actual.start - float(wanted["start"]))
        end_diff = abs(actual.end - float(wanted["end"]))
        diffs.append(max(start_diff, end_diff))

    ordered = sorted(diffs)
    percentile_index = max(0, math.ceil(0.95 * len(ordered)) - 1)
    p95 = ordered[percentile_index]
    maximum = max(diffs)
    within = sum(1 for diff in diffs if diff <= THRESHOLD_WITHIN) / len(diffs)
    worst = sorted(
        zip(diffs, [word["text"] for word in expected], outcome.words),
        key=lambda item: item[0],
        reverse=True,
    )[:10]

    print(
        json.dumps(
            {
                "words": len(diffs),
                "maxDiff": round(maximum, 4),
                "p95Diff": round(p95, 4),
                "within0.04": round(within, 4),
            },
            separators=(",", ":"),
        )
    )
    for diff, text, actual in worst:
        print(f"worst diff={diff:.4f} word={text!r} start={actual.start:.3f} end={actual.end:.3f}")

    assert maximum <= THRESHOLD_MAX, f"max diff {maximum:.4f} exceeds {THRESHOLD_MAX}"
    assert within >= MIN_WITHIN_FRACTION, f"only {within:.1%} within {THRESHOLD_WITHIN}s"
