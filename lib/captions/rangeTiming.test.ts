import { describe, expect, it } from "vitest";

import { recalculateApproximateWords, type CaptionCue, type TimedWord } from "./document";
import { contiguousRangeIds, planShift, planStretch, restoreRangeCueTiming } from "./rangeTiming";

function cue(id: string, startMs: number, endMs: number, words?: TimedWord[]): CaptionCue {
  return words ? { id, startMs, endMs, text: words.map((word) => word.text).join(" "), words }
    : recalculateApproximateWords({ id, startMs, endMs, text: `${id} words`, words: [] }, {}, (() => {
      let index = 0;
      return () => `${id}-word-${++index}`;
    })());
}

const base = [
  cue("a", 0, 800),
  cue("b", 1_000, 1_800),
  cue("c", 2_000, 3_000),
  cue("d", 3_500, 4_200),
];

describe("contiguousRangeIds", () => {
  it("selects in cue order in either direction and disappears when an endpoint is removed", () => {
    expect(contiguousRangeIds(base, "b", "d")).toEqual(["b", "c", "d"]);
    expect(contiguousRangeIds(base, "d", "b")).toEqual(["b", "c", "d"]);
    expect(contiguousRangeIds(base.filter((item) => item.id !== "b"), "b", "d")).toEqual([]);
  });
});

describe("planShift", () => {
  it("shifts a contiguous range and captures original timing", () => {
    const plan = planShift(base, ["b", "c"], 100, 5_000);
    expect(plan.errors).toEqual([]);
    expect(plan.cues.map((item) => [item.id, item.startMs, item.endMs])).toEqual([
      ["a", 0, 800], ["b", 1_100, 1_900], ["c", 2_100, 3_100], ["d", 3_500, 4_200],
    ]);
    expect(plan.cues[1].originalTiming).toEqual({ startMs: 1_000, endMs: 1_800 });
  });

  it.each([
    ["negative", ["a"], -1, 5_000, "START_NEGATIVE"],
    ["past end", ["d"], 801, 5_000, "END_PAST_DURATION"],
    ["previous overlap", ["b"], -201, 5_000, "OUTSIDE_OVERLAP"],
    ["next overlap", ["c"], 501, 5_000, "OUTSIDE_OVERLAP"],
    ["non finite", ["b"], Number.NaN, 5_000, "NON_FINITE_INPUT"],
    ["non contiguous", ["a", "c"], 0, 5_000, "RANGE_NOT_CONTIGUOUS"],
  ])("blocks %s", (_label, ids, delta, duration, code) => {
    const plan = planShift(base, ids as string[], delta as number, duration as number);
    expect(plan.errors[0].code).toBe(code);
    expect(plan.cues).toBe(base);
    expect(plan.errors[0].message.length).toBeGreaterThan(10);
  });

  it("accepts a single cue, the whole document, and a zero delta", () => {
    expect(planShift(base, ["b"], 0, 5_000).errors).toEqual([]);
    expect(planShift(base, base.map((item) => item.id), 100, 5_000).summary.cueCount).toBe(4);
  });

  it("moves provider and manual words by the same delta and recalculates approximate words", () => {
    const words: TimedWord[] = [
      { id: "p", text: "provider", startMs: 1_000, endMs: 1_300, timingSource: "provider" },
      { id: "m", text: "manual", startMs: 1_300, endMs: 1_600, timingSource: "manual" },
      { id: "a", text: "approx", startMs: 1_600, endMs: 1_800, timingSource: "approximate" },
    ];
    const plan = planShift([cue("mixed", 1_000, 1_900, words)], ["mixed"], 200, 3_000);
    expect(plan.cues[0].words).toEqual([
      { ...words[0], startMs: 1_200, endMs: 1_500 },
      { ...words[1], startMs: 1_500, endMs: 1_800 },
      { ...words[2], startMs: 1_800, endMs: 2_100 },
    ]);
    expect(plan.cues[0].words.every((word) =>
      word.startMs >= plan.cues[0].startMs && word.endMs <= plan.cues[0].endMs
    )).toBe(true);
  });
});

describe("planStretch", () => {
  it("maps anchors exactly and interiors proportionally with millisecond rounding", () => {
    const plan = planStretch(base, "b", "c", 900, 3_500, 5_000);
    expect(plan.errors).toEqual([]);
    expect(plan.cues[1].startMs).toBe(900);
    expect(plan.cues[2].endMs).toBe(3_500);
    expect(plan.cues[1].endMs).toBe(1_940);
    expect(plan.cues[2].startMs).toBe(2_200);
    expect(plan.cues.map((item) => item.id)).toEqual(["a", "b", "c", "d"]);
  });

  it.each([
    ["negative", "a", "b", -1, 1_800, "START_NEGATIVE"],
    ["past end", "c", "d", 2_000, 5_001, "END_PAST_DURATION"],
    ["previous overlap", "b", "c", 700, 3_000, "OUTSIDE_OVERLAP"],
    ["next overlap", "b", "c", 1_000, 3_600, "OUTSIDE_OVERLAP"],
    ["too short", "b", "c", 1_000, 1_400, "CUE_TOO_SHORT"],
    ["non finite", "b", "c", Number.POSITIVE_INFINITY, 3_000, "NON_FINITE_INPUT"],
  ])("blocks %s", (_label, first, last, start, end, code) => {
    const plan = planStretch(base, first as string, last as string, start as number, end as number, 5_000);
    expect(plan.errors[0].code).toBe(code);
    expect(plan.cues).toBe(base);
  });

  it("supports a single cue and whole-document range", () => {
    expect(planStretch(base, "b", "b", 1_000, 1_900, 5_000).errors).toEqual([]);
    expect(planStretch(base, "a", "d", 0, 4_500, 5_000).summary.cueCount).toBe(4);
  });

  it("compresses then stretches within one millisecond", () => {
    const compressed = planStretch(base, "b", "c", 1_000, 2_600, 5_000);
    expect(compressed.errors).toEqual([]);
    const restored = planStretch(compressed.cues, "b", "c", 1_000, 3_000, 5_000);
    expect(restored.errors).toEqual([]);
    for (const [index, original] of base.entries()) {
      expect(Math.abs(restored.cues[index].startMs - original.startMs)).toBeLessThanOrEqual(1);
      expect(Math.abs(restored.cues[index].endMs - original.endMs)).toBeLessThanOrEqual(1);
    }
  });

  it("scales provider/manual words and keeps approximate words inside cues", () => {
    const words: TimedWord[] = [
      { id: "p", text: "provider", startMs: 1_000, endMs: 1_300, timingSource: "provider" },
      { id: "m", text: "manual", startMs: 1_300, endMs: 1_600, timingSource: "manual" },
      { id: "a", text: "approx", startMs: 1_600, endMs: 1_900, timingSource: "approximate" },
    ];
    const plan = planStretch([cue("mixed", 1_000, 1_900, words)], "mixed", "mixed", 2_000, 3_800, 5_000);
    expect(plan.errors).toEqual([]);
    expect(plan.cues[0].words[0]).toMatchObject({ startMs: 2_000, endMs: 2_600 });
    expect(plan.cues[0].words[1]).toMatchObject({ startMs: 2_600, endMs: 3_200 });
    expect(plan.cues[0].words.every((word) =>
      word.startMs >= 2_000 && word.endMs <= 3_800
    )).toBe(true);
  });
});

describe("restoreRangeCueTiming", () => {
  it("restores approximate, provider, and manual words inside original cue bounds", () => {
    const source = cue("mixed", 1_000, 2_000, [
      { id: "p", text: "provider", startMs: 1_000, endMs: 1_300, timingSource: "provider" },
      { id: "m", text: "manual", startMs: 1_300, endMs: 1_600, timingSource: "manual" },
      { id: "a", text: "approx", startMs: 1_600, endMs: 2_000, timingSource: "approximate" },
    ]);
    const shifted = planShift([source], [source.id], 500, 3_000).cues[0];
    const restored = restoreRangeCueTiming(shifted);
    expect(restored).toMatchObject({ startMs: 1_000, endMs: 2_000 });
    expect(restored.words.slice(0, 2)).toEqual(source.words.slice(0, 2));
    expect(restored.words[2]).toMatchObject({ startMs: 1_667, endMs: 2_000 });
    expect(restored.words.every((word) => word.startMs >= 1_000 && word.endMs <= 2_000)).toBe(true);
  });
});
