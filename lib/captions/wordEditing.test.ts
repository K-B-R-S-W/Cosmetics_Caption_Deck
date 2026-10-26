import { describe, expect, it } from "vitest";

import type { CaptionCue } from "./document";
import {
  MINIMUM_WORD_DURATION_MS,
  countManualTimingCaptions,
  freezeWordTiming,
  planWordEdit,
} from "./wordEditing";

function cue(): CaptionCue {
  return {
    id: "cue",
    startMs: 1_000,
    endMs: 2_000,
    text: "one two three",
    words: [
      { id: "one", text: "one", startMs: 1_000, endMs: 1_250, timingSource: "provider" },
      { id: "two", text: "two", startMs: 1_350, endMs: 1_600, timingSource: "provider" },
      { id: "three", text: "three", startMs: 1_700, endMs: 2_000, timingSource: "provider" },
    ],
  };
}

describe("planWordEdit", () => {
  it.each([
    [{ type: "move", deltaMs: 50 } as const, [1_400, 1_650]],
    [{ type: "resize-start", timeMs: 1_400 } as const, [1_400, 1_600]],
    [{ type: "resize-end", timeMs: 1_650 } as const, [1_350, 1_650]],
  ])("plans %o without mutating source", (edit, expected) => {
    const source = cue();
    const result = planWordEdit(source, "two", edit);
    expect(result.errors).toEqual([]);
    expect([result.words[1].startMs, result.words[1].endMs]).toEqual(expected);
    expect(source.words[1]).toMatchObject({ startMs: 1_350, endMs: 1_600 });
  });

  it("moves a linked boundary or only the requested side", () => {
    const linked = planWordEdit(cue(), "one", { type: "boundary", timeMs: 1_300 });
    expect(linked.words.slice(0, 2).map((word) => [word.startMs, word.endMs]))
      .toEqual([[1_000, 1_300], [1_300, 1_600]]);
    const previousOnly = planWordEdit(cue(), "one", {
      type: "boundary", timeMs: 1_300, single: true, side: "previous",
    });
    expect(previousOnly.words.slice(0, 2).map((word) => [word.startMs, word.endMs]))
      .toEqual([[1_000, 1_300], [1_350, 1_600]]);
    const nextOnly = planWordEdit(cue(), "one", {
      type: "boundary", timeMs: 1_300, single: true, side: "next",
    });
    expect(nextOnly.words.slice(0, 2).map((word) => [word.startMs, word.endMs]))
      .toEqual([[1_000, 1_250], [1_300, 1_600]]);
  });

  it.each([
    ["neighbor overlap", "two", { type: "move", deltaMs: -150 } as const, "WORD_OVERLAP"],
    ["outside cue", "one", { type: "move", deltaMs: -1 } as const, "OUTSIDE_CUE"],
    ["below minimum", "two", { type: "resize-end", timeMs: 1_350 + MINIMUM_WORD_DURATION_MS - 1 } as const, "WORD_TOO_SHORT"],
    ["non-finite", "two", { type: "move", deltaMs: Number.NaN } as const, "NON_FINITE_TIME"],
    ["non-integer", "two", { type: "resize-start", timeMs: 1_400.5 } as const, "NON_FINITE_TIME"],
    ["last boundary", "three", { type: "boundary", timeMs: 1_800 } as const, "BOUNDARY_NOT_AVAILABLE"],
  ])("rejects %s with a nearest-valid message", (_name, id, edit, code) => {
    const result = planWordEdit(cue(), id, edit);
    expect(result.errors[0].code).toBe(code);
    expect(result.errors[0].message.length).toBeGreaterThan(10);
  });

  it("supports a single-word caption and preserves legal gaps", () => {
    const source = cue();
    source.text = "one";
    source.words = [source.words[0]];
    expect(planWordEdit(source, "one", { type: "move", deltaMs: 100 }).errors).toEqual([]);
    const gap = planWordEdit(cue(), "two", { type: "resize-start", timeMs: 1_450 });
    expect(gap.errors).toEqual([]);
    expect(gap.words[0].endMs).toBe(1_250);
  });
});

describe("manual timing helpers", () => {
  it("freezes all words without changing times and counts manual captions", () => {
    const source = cue();
    const frozen = freezeWordTiming(source.words);
    expect(frozen.every((word) => word.timingSource === "manual")).toBe(true);
    expect(frozen.map(({ startMs, endMs }) => ({ startMs, endMs })))
      .toEqual(source.words.map(({ startMs, endMs }) => ({ startMs, endMs })));
    expect(countManualTimingCaptions([{ ...source, words: frozen }, source])).toBe(1);
  });
});
