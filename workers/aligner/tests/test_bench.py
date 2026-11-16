import json
from pathlib import Path

import pytest

from aligner_worker.bench import load_words


def test_load_words_from_fixture_shape(tmp_path):
    path = tmp_path / "words.json"
    path.write_text(
        json.dumps({"words": [{"text": "The"}, {"text": "Ordinary"}]}),
        encoding="utf-8",
    )
    assert load_words(path) == ["The", "Ordinary"]


def test_load_words_from_plain_list(tmp_path):
    path = tmp_path / "words.json"
    path.write_text(json.dumps(["one", "two"]), encoding="utf-8")
    assert load_words(path) == ["one", "two"]


def test_load_words_rejects_empty(tmp_path):
    path = tmp_path / "words.json"
    path.write_text(json.dumps({"words": []}), encoding="utf-8")
    with pytest.raises(ValueError):
        load_words(path)


def test_load_words_rejects_unknown_shape(tmp_path):
    path = tmp_path / "words.json"
    path.write_text(json.dumps({"other": 1}), encoding="utf-8")
    with pytest.raises(ValueError):
        load_words(path)
