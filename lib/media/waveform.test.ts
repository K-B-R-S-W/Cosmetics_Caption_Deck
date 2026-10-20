import { describe, expect, it } from "vitest";

import {
  SILENCE_AMPLITUDE_THRESHOLD,
  SILENCE_MIN_DURATION_MS,
  detectSilenceRegions,
  downsamplePeaks,
  silenceEdges,
  waveformBucketCount,
} from "./waveform";

describe("waveform peak processing", () => {
  it("downsamples fixed input into min/max bucket pairs", () => {
    const values = downsamplePeaks(
      new Float32Array([-1, -0.5, 0.25, 1, -0.2, 0.4, -0.8, 0.1]),
      1_000,
      2,
    );
    expect(Array.from(values.slice(0, 2))).toEqual([-1, 1]);
    expect(values[2]).toBeCloseTo(-0.8);
    expect(values[3]).toBeCloseTo(0.4);
  });

  it("detects only silence regions meeting the documented threshold and duration", () => {
    const values = new Float32Array([
      -0.01, 0.01,
      -0.02, 0.02,
      -0.01, 0.01,
      -0.01, 0.01,
      -0.8, 0.7,
      0, 0,
      0, 0,
    ]);
    const regions = detectSilenceRegions({ durationMs: 700, bucketCount: 7, values });

    expect(SILENCE_AMPLITUDE_THRESHOLD).toBe(0.025);
    expect(SILENCE_MIN_DURATION_MS).toBe(400);
    expect(regions).toEqual([{ startMs: 0, endMs: 400 }]);
    expect(silenceEdges(regions)).toEqual([0, 400]);
  });

  it("processes a 240-second low-rate fixture within the responsiveness budget", () => {
    const samples = new Float32Array(4_000 * 240);
    for (let index = 0; index < samples.length; index += 1) {
      samples[index] = Math.sin(index / 20);
    }
    const started = performance.now();
    const values = downsamplePeaks(samples, 240_000);

    expect(values).toHaveLength(waveformBucketCount(240_000) * 2);
    expect(performance.now() - started).toBeLessThan(250);
  });
});
