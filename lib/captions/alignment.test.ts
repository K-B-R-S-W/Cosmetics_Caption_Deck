import { describe, expect, it } from "vitest";

import {
  applyAlignmentToDocument,
  type AlignmentWordTime,
} from "./alignment";
import {
  captionEditorReducer as reduce,
  createCaptionEditorState,
  type CaptionEditorState,
} from "./commands";
import {
  createProjectDocument,
  fromTranscriptionResult,
  type TranscriptionCaption,
} from "./document";
import { regroupCues } from "./regroup";

const captions: TranscriptionCaption[] = [
  {
    s: 0,
    e: 2,
    t: "The Ordinary toner",
    timingSource: "model",
    words: [
      { text: "The", start: 0, end: 0.2 },
      { text: "Ordinary", start: 0.2, end: 0.7 },
      { text: "toner", start: 0.7, end: 1.5 },
    ],
  },
  {
    s: 2.5,
    e: 4,
    t: "Apply nightly",
    timingSource: "estimated",
  },
];

function document() {
  return createProjectDocument({ cues: fromTranscriptionResult(captions) });
}

function stateWithDuration(durationMs = 10_000): CaptionEditorState {
  return { ...createCaptionEditorState(document()), videoDurationMs: durationMs };
}

function times(values: readonly [string, number, number][]): AlignmentWordTime[] {
  return values.map(([id, start, end]) => ({ id, start, end }));
}

describe("applyAlignmentToDocument", () => {
  it("applies by id and moves cue edges to the first/last word", () => {
    const next = applyAlignmentToDocument(
      document(),
      times([
        ["c1w1", 0.1, 0.3],
        ["c1w2", 0.3, 0.9],
        ["c1w3", 0.9, 1.8],
      ]),
      captions,
      10_000,
    );
    expect(next.cues[0].words.map((word) => [word.startMs, word.endMs, word.timingSource])).toEqual([
      [100, 300, "aligned"],
      [300, 900, "aligned"],
      [900, 1_800, "aligned"],
    ]);
    expect(next.cues[0].startMs).toBe(100);
    expect(next.cues[0].endMs).toBe(1_800);
    expect(next.cues[0].originalTiming).toEqual({ startMs: 0, endMs: 2_000 });
  });

  it("skips unknown ids, manual words and already aligned words", () => {
    const base = document();
    base.cues[0].words[1] = { ...base.cues[0].words[1], timingSource: "manual" };
    const once = applyAlignmentToDocument(
      base,
      times([
        ["missing", 0, 1],
        ["c1w1", 0.2, 0.4],
        ["c1w2", 1, 2],
        ["c1w3", 2, 3],
      ]),
      captions,
      10_000,
    );
    expect(once.cues[0].words[0]).toMatchObject({ startMs: 200, endMs: 400, timingSource: "aligned" });
    expect(once.cues[0].words[1]).toMatchObject({ startMs: 200, endMs: 700, timingSource: "manual" });
    expect(once.cues[0].words[2].timingSource).toBe("aligned");

    const twice = applyAlignmentToDocument(
      once,
      times([
        ["c1w1", 0.5, 0.6],
        ["c1w2", 0.6, 0.7],
        ["c1w3", 0.7, 0.8],
      ]),
      captions,
      10_000,
    );
    expect(twice).toBe(once);
  });

  it("never overlaps a neighbour or breaks the minimum cue duration", () => {
    const base = document();
    const next = applyAlignmentToDocument(
      base,
      times([
        ["c1w1", 2.2, 2.4],
        ["c1w2", 2.4, 2.6],
        ["c1w3", 2.6, 3.5],
      ]),
      captions,
      10_000,
    );
    expect(next.cues[0].endMs).toBeLessThanOrEqual(next.cues[1].startMs);
    expect(next.cues[0].endMs - next.cues[0].startMs).toBeGreaterThanOrEqual(300);
  });

  it("clamps the tail to the audio duration", () => {
    const base = document();
    const next = applyAlignmentToDocument(
      base,
      times([
        ["c2w1", 3.8, 4.4],
        ["c2w2", 4.4, 5.2],
      ]),
      captions,
      4_000,
    );
    expect(next.cues[1].endMs).toBe(4_000);
    expect(next.cues[1].words.at(-1)?.endMs).toBe(4_000);
  });

  it("expands a too-short cue to the minimum duration", () => {
    const base = document();
    const next = applyAlignmentToDocument(
      base,
      times([
        ["c2w1", 3.0, 3.05],
        ["c2w2", 3.05, 3.1],
      ]),
      captions,
      10_000,
    );
    expect(next.cues[1].endMs - next.cues[1].startMs).toBeGreaterThanOrEqual(300);
  });

  it("keeps ids and word-matched caption timing after regroup", () => {
    const aligned = applyAlignmentToDocument(
      document(),
      times([
        ["c1w1", 0.1, 0.3],
        ["c1w2", 0.3, 0.9],
        ["c1w3", 0.9, 1.8],
        ["c2w1", 2.6, 3.1],
        ["c2w2", 3.1, 3.8],
      ]),
      captions,
      10_000,
    );
    const result = regroupCues(aligned, "auto", { videoDurationMs: 10_000 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const ids = new Set(result.document.cues.flatMap((cue) => cue.words.map((word) => word.id)));
    for (const word of aligned.cues.flatMap((cue) => cue.words)) {
      expect(ids.has(word.id)).toBe(true);
    }
    for (const cue of result.document.cues) {
      expect(cue.startMs).toBe(Math.min(...cue.words.map((word) => word.startMs)));
      expect(cue.endMs).toBe(Math.max(...cue.words.map((word) => word.endMs)));
    }
  });

  it("skips a cue whose ids were replaced by a split", () => {
    const base = document();
    const split = reduce(
      { ...createCaptionEditorState(base), videoDurationMs: 10_000 },
      {
        type: "splitCue",
        cueId: base.cues[1].id,
        playheadMs: 3_200,
        newCueId: "split-cue",
        newWordIdPrefix: "split-word",
      },
    );
    const next = applyAlignmentToDocument(
      split.present,
      times([
        ["c1w1", 0.1, 0.2],
        ["c2w1", 0, 1],
      ]),
      captions,
      10_000,
    );
    expect(next.cues[0].words[0].timingSource).toBe("aligned");
  });

  it("is one undo step and redo reapplies it", () => {
    const initial = stateWithDuration();
    const applied = reduce(initial, {
      type: "applyAlignment",
      source: captions,
      words: times([["c1w1", 0.1, 0.3]]),
    });
    expect(applied.past).toHaveLength(1);
    expect(applied.present.cues[0].words[0].timingSource).toBe("aligned");
    const undone = reduce(applied, { type: "undo" });
    expect(undone.present).toEqual(initial.present);
    const redone = reduce(undone, { type: "redo" });
    expect(redone.present.cues[0].words[0].timingSource).toBe("aligned");
  });

  describe("captions that no longer come from the aligned transcription", () => {
    const staleTimes = times([
      ["c1w1", 1.0, 1.4],
      ["c1w2", 1.4, 2.0],
      ["c1w3", 2.0, 2.8],
      ["c2w1", 5.0, 5.9],
      ["c2w2", 5.9, 6.9],
    ]);
    const imported = (replacement: TranscriptionCaption[]) =>
      createProjectDocument({ cues: fromTranscriptionResult(replacement) });

    it("leaves an unrelated SRT import alone", () => {
      const srt = imported([
        { s: 10, e: 14, t: "completely different text" },
        { s: 20, e: 24, t: "second line" },
      ]);
      expect(applyAlignmentToDocument(srt, staleTimes, captions, 30_000)).toBe(srt);
    });

    it("leaves an SRT with the same words but corrected timings alone", () => {
      const srt = imported([
        { s: 10, e: 14, t: "The Ordinary toner" },
        { s: 20, e: 24, t: "Apply nightly" },
      ]);
      expect(applyAlignmentToDocument(srt, staleTimes, captions, 30_000)).toBe(srt);
    });

    it("does not retime a word whose text was changed", () => {
      const base = document();
      base.cues[0].words[2] = { ...base.cues[0].words[2], text: "serum" };
      const next = applyAlignmentToDocument(
        base,
        times([["c1w3", 0.9, 1.8]]),
        captions,
        10_000,
      );
      expect(next).toBe(base);
    });
  });

  it("does not create history for an empty apply", () => {
    const initial = stateWithDuration();
    const next = reduce(initial, { type: "applyAlignment", source: captions, words: [] });
    expect(next.present).toBe(initial.present);
    expect(next.past).toHaveLength(0);
  });

  it("stays fast for 300 words", () => {
    const many: TranscriptionCaption[] = Array.from({ length: 10 }, (_, cueIndex) => ({
      s: cueIndex * 3,
      e: cueIndex * 3 + 2.5,
      t: Array.from({ length: 30 }, (_, wordIndex) => `w${cueIndex}_${wordIndex}`).join(" "),
      timingSource: "estimated" as const,
    }));
    const base = createProjectDocument({ cues: fromTranscriptionResult(many) });
    const words = base.cues.flatMap((cue) =>
      cue.words.map((word, index) => ({
        id: word.id,
        start: cue.startMs / 1_000 + index * 0.05,
        end: cue.startMs / 1_000 + index * 0.05 + 0.04,
      }))
    );
    const started = performance.now();
    const next = applyAlignmentToDocument(base, words, many, 30_000);
    const elapsed = performance.now() - started;
    expect(next.cues[0].words[0].timingSource).toBe("aligned");
    expect(elapsed).toBeLessThan(100);
  });
});
