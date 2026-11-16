import math

import pytest

from aligner_worker.align import (
    AlignedWord,
    AlignmentFailedError,
    AlignmentValidationError,
    BackendResult,
    RawWord,
    align_words,
    available_cpu_count,
    configure_torch_threads,
)


class FakeBackend:
    def __init__(self, words, emission_sec=0.1, align_sec=0.2):
        self.words = words
        self.emission_sec = emission_sec
        self.align_sec = align_sec
        self.calls = []

    def align(self, audio_path, words, language):
        self.calls.append((audio_path, words, language))
        return BackendResult(
            words=self.words,
            emission_sec=self.emission_sec,
            align_sec=self.align_sec,
        )


def ids(count):
    return [f"w{index}" for index in range(count)]


def raw(count, duration=10.0):
    step = duration / count
    return [
        RawWord(text=f"word{index}", start=index * step, end=(index + 1) * step)
        for index in range(count)
    ]


def test_id_mapping_by_position_and_timings():
    backend = FakeBackend(raw(3))
    outcome = align_words(
        backend,
        "audio.wav",
        ids(3),
        ["one", "two", "three"],
        10.0,
        language="sin",
    )
    assert [word.id for word in outcome.words] == ["w0", "w1", "w2"]
    assert outcome.words[0].start == 0.0
    assert outcome.words[2].end == pytest.approx(10.0)
    assert outcome.emission_sec == 0.1
    assert outcome.align_sec == 0.2
    assert backend.calls == [("audio.wav", ["one", "two", "three"], "sin")]


def test_count_mismatch_is_validation_failed():
    backend = FakeBackend(raw(2))
    with pytest.raises(AlignmentValidationError):
        align_words(backend, "a.wav", ids(3), ["a", "b", "c"], 10.0, language="sin")


@pytest.mark.parametrize(
    "word",
    [
        RawWord("a", math.nan, 1.0),
        RawWord("a", 0.0, math.inf),
        RawWord("a", -0.1, 1.0),
        RawWord("a", 2.0, 1.0),
        RawWord("a", 1.0, 11.0),
    ],
)
def test_invalid_times_are_rejected(word):
    backend = FakeBackend([word])
    with pytest.raises(AlignmentValidationError):
        align_words(backend, "a.wav", ["w"], ["a"], 10.0, language="sin")


def test_end_within_tolerance_is_accepted():
    backend = FakeBackend([RawWord("a", 9.0, 10.049)])
    outcome = align_words(backend, "a.wav", ["w"], ["a"], 10.0, language="sin")
    assert outcome.words[0].end == pytest.approx(10.049)


def test_end_past_tolerance_is_rejected():
    backend = FakeBackend([RawWord("a", 9.0, 10.051)])
    with pytest.raises(AlignmentValidationError):
        align_words(backend, "a.wav", ["w"], ["a"], 10.0, language="sin")


def test_decreasing_starts_are_rejected():
    backend = FakeBackend(
        [
            RawWord("a", 2.0, 3.0),
            RawWord("b", 1.0, 2.0),
        ]
    )
    with pytest.raises(AlignmentValidationError):
        align_words(backend, "a.wav", ids(2), ["a", "b"], 10.0, language="sin")


def test_empty_input_is_rejected():
    backend = FakeBackend([])
    with pytest.raises(AlignmentValidationError):
        align_words(backend, "a.wav", [], [], 10.0, language="sin")


def test_tail_stretched_flag_is_metric_only():
    backend = FakeBackend(
        [
            RawWord("a", 0.0, 1.0),
            RawWord("b", 8.0, 10.0),
        ]
    )
    outcome = align_words(
        backend,
        "a.wav",
        ids(2),
        ["a", "b"],
        10.0,
        language="sin",
    )
    assert outcome.tail_stretched is True
    assert outcome.words[-1].end == pytest.approx(10.0)


def test_tail_flag_requires_long_word():
    backend = FakeBackend([RawWord("a", 9.8, 10.0)])
    outcome = align_words(backend, "a.wav", ["w"], ["a"], 10.0, language="sin")
    assert outcome.tail_stretched is False


def test_tail_flag_requires_audio_end():
    backend = FakeBackend([RawWord("a", 7.0, 9.0)])
    outcome = align_words(backend, "a.wav", ["w"], ["a"], 10.0, language="sin")
    assert outcome.tail_stretched is False


def test_backend_crash_maps_to_alignment_failed():
    class Broken:
        def align(self, audio_path, words, language):
            raise RuntimeError("boom")

    with pytest.raises(AlignmentFailedError):
        align_words(Broken(), "a.wav", ["w"], ["a"], 10.0, language="sin")


def test_available_cpu_count_falls_back(monkeypatch):
    import os

    monkeypatch.delattr(os, "sched_getaffinity", raising=False)
    monkeypatch.setattr(os, "cpu_count", lambda: 3)
    assert available_cpu_count() == 3


def test_available_cpu_count_never_zero(monkeypatch):
    import os

    monkeypatch.delattr(os, "sched_getaffinity", raising=False)
    monkeypatch.setattr(os, "cpu_count", lambda: None)
    assert available_cpu_count() == 1


def test_configure_torch_threads_calls_set_num_threads():
    class FakeTorch:
        def __init__(self):
            self.calls = []

        def set_num_threads(self, count):
            self.calls.append(count)

    fake = FakeTorch()
    count = configure_torch_threads(fake)
    assert count >= 1
    assert fake.calls == [count]
