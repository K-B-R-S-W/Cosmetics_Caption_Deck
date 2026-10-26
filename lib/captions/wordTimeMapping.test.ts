import { describe, expect, it } from "vitest";

import type { CaptionCue } from "./document";
import { affineTimeMapper, mapWordsForCueTiming, retimeCue } from "./wordTimeMapping";

const cue: CaptionCue = {
  id: "cue",
  startMs: 1_000,
  endMs: 2_000,
  text: "approx provider manual",
  words: [
    { id: "a", text: "approx", startMs: 1_000, endMs: 1_333, timingSource: "approximate" },
    { id: "p", text: "provider", startMs: 1_350, endMs: 1_650, timingSource: "provider" },
    { id: "m", text: "manual", startMs: 1_700, endMs: 2_000, timingSource: "manual" },
  ],
};

describe("shared cue word mapping", () => {
  it("recalculates approximate words and affinely maps provider/manual words", () => {
    const mapped = mapWordsForCueTiming(
      cue,
      1_100,
      2_300,
      affineTimeMapper(1_000, 2_000, 1_100, 2_300),
    );
    expect(mapped).toEqual([
      { ...cue.words[0], startMs: 1_100, endMs: 1_500 },
      { ...cue.words[1], startMs: 1_520, endMs: 1_880 },
      { ...cue.words[2], startMs: 1_940, endMs: 2_300 },
    ]);
  });

  it("captures original cue timing once and retains word provenance", () => {
    const first = retimeCue(cue, 1_100, 2_100, (time) => time + 100);
    const second = retimeCue(first, 1_200, 2_200, (time) => time + 100);
    expect(second.originalTiming).toEqual({ startMs: 1_000, endMs: 2_000 });
    expect(second.words.map((word) => word.timingSource))
      .toEqual(["approximate", "provider", "manual"]);
  });
});
