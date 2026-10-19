import { describe, expect, it } from "vitest";

import { visiblePeakRange } from "./WaveformCanvas";

describe("waveform canvas visibility", () => {
  it("limits drawing to buckets visible at the current zoom and scroll", () => {
    const range = visiblePeakRange(
      { durationMs: 240_000, bucketCount: 4_800 },
      4_800,
      960,
      0.048,
    );

    expect(range.start).toBe(1_999);
    expect(range.end).toBe(2_401);
    expect(range.end - range.start).toBeLessThan(4_800);
  });
});

