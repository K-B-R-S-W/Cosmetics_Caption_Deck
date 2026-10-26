import { describe, expect, it } from "vitest";

import { snapTimelineTime } from "../captions/snapping";
import { deriveSpeechEdges } from "./snapEdges";

function peaks(values: readonly number[], durationMs = values.length * 100) {
  return {
    durationMs,
    bucketCount: values.length,
    values: Float32Array.from(values.flatMap((value) => [-value, value])),
  };
}

describe("deriveSpeechEdges", () => {
  it("uses hysteresis and minimum silence to derive sorted speech boundaries", () => {
    expect(deriveSpeechEdges(peaks([0, 0, .05, .06, .02, .02, .02, 0, .05, .05])))
      .toEqual([200, 400, 800, 1_000]);
  });

  it("handles empty, silent, clipped and very short media deterministically", () => {
    expect(deriveSpeechEdges({ durationMs: 0, bucketCount: 0, values: new Float32Array() })).toEqual([]);
    expect(deriveSpeechEdges(peaks([0, 0, 0]))).toEqual([]);
    expect(deriveSpeechEdges(peaks([1, 1, 1]))).toEqual([0, 300]);
    expect(deriveSpeechEdges(peaks([0.05], 20))).toEqual([0, 20]);
  });

  it("caches by media identity", () => {
    const source = peaks([0, .1, .1, 0, 0, 0]);
    const identity = {};
    expect(deriveSpeechEdges(source, identity)).toBe(deriveSpeechEdges(source, identity));
  });

  it("feeds the existing timeline silence-edge extension point without changing snapping", () => {
    const silenceEdgesMs = deriveSpeechEdges(peaks([0, 0, .1, .1, 0, 0, 0]));
    expect(snapTimelineTime({
      timeMs: 405,
      zoom: 1,
      thresholdPx: 8,
      playheadMs: 900,
      neighborEdgesMs: [],
      durationMs: 1_000,
      silenceEdgesMs,
    })).toEqual({ timeMs: 400, snapped: true, source: "silence" });
  });
});
