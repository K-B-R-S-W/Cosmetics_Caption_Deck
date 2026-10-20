import { describe, expect, it } from "vitest";

import type { CaptionCue } from "@/lib/captions";
import {
  isAutoScrollAllowed,
  layoutTimelineCues,
  timelineTickIntervalSeconds,
  timelineTicks,
} from "./Timeline";

function cue(id: string, startMs: number, endMs: number): CaptionCue {
  return { id, startMs, endMs, text: id, words: [] };
}

describe("timeline layout", () => {
  it("positions cue blocks directly from millisecond timing", () => {
    expect(layoutTimelineCues([
      cue("a", 1_000, 2_500),
      cue("b", 3_000, 3_300),
    ], 2)).toEqual([
      { id: "a", leftPx: 96, widthPx: 144 },
      { id: "b", leftPx: 288, widthPx: 28.8 },
    ]);
  });

  it("keeps dense non-overlapping cues at their true positions", () => {
    const cues = Array.from({ length: 300 }, (_, index) =>
      cue(`cue-${index}`, index * 800, index * 800 + 300)
    );
    const started = performance.now();
    const layout = layoutTimelineCues(cues, 4);

    expect(layout).toHaveLength(300);
    for (let index = 1; index < layout.length; index += 1) {
      expect(layout[index].leftPx).toBeGreaterThanOrEqual(
        layout[index - 1].leftPx + layout[index - 1].widthPx,
      );
    }
    expect(performance.now() - started).toBeLessThan(100);
  });

  it("adapts ruler intervals and covers the full duration", () => {
    expect(timelineTickIntervalSeconds(0.5)).toBe(5);
    expect(timelineTickIntervalSeconds(4)).toBe(1);
    expect(timelineTicks(7_500, 1)).toEqual([0, 2_000, 4_000, 6_000, 7_500]);
  });

  it("yields auto-scroll until the manual-scroll idle expires", () => {
    expect(isAutoScrollAllowed(2_000, 1_000)).toBe(false);
    expect(isAutoScrollAllowed(2_500, 1_000)).toBe(true);
  });
});
