import { describe, expect, it } from "vitest";

import { snapTimelineTime } from "./snapping";

describe("timeline snapping", () => {
  const base = {
    zoom: 1,
    thresholdPx: 8,
    playheadMs: 1_000,
    neighborEdgesMs: [2_000, 3_000],
    durationMs: 4_000,
  };

  it.each([
    [40, 0, "video-start"],
    [1_050, 1_000, "playhead"],
    [2_100, 2_000, "neighbor"],
    [3_940, 4_000, "video-end"],
  ] as const)("snaps %i ms to %i ms (%s)", (timeMs, expected, source) => {
    expect(snapTimelineTime({ ...base, timeMs })).toEqual({
      timeMs: expected,
      snapped: true,
      source,
    });
  });

  it("converts the pixel threshold using zoom", () => {
    expect(snapTimelineTime({ ...base, timeMs: 1_100, zoom: 1 }).snapped).toBe(true);
    expect(snapTimelineTime({ ...base, timeMs: 1_100, zoom: 4 }).snapped).toBe(false);
  });

  it("provides the silence extension point without requiring waveform data", () => {
    expect(snapTimelineTime({
      ...base,
      timeMs: 2_510,
      silenceEdgesMs: [2_500],
    })).toEqual({ timeMs: 2_500, snapped: true, source: "silence" });
  });
});
