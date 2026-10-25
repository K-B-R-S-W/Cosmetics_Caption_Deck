import { describe, expect, it } from "vitest";

import {
  captionEditorReducer,
  createAutoSplitLongCueCommand,
  createCaptionEditorState,
} from "./commands";
import { createProjectDocument, recalculateApproximateWords, type CaptionCue } from "./document";
import { proposeLongCaptionSplit } from "./textLimits";

function percentile(values: readonly number[], percentileValue: number): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(percentileValue * sorted.length) - 1] ?? 0;
}

function fixture(): readonly CaptionCue[] {
  return Array.from({ length: 500 }, (_, index) => {
    const text = index === 250 ? "a ".repeat(51).trim() : `caption ${index}`;
    return recalculateApproximateWords({
      id: `cue-${index}`,
      startMs: index * 2_000,
      endMs: index * 2_000 + 1_000,
      text,
      words: [],
    }, {}, (() => {
      let wordIndex = 0;
      return () => `cue-${index}-word-${++wordIndex}`;
    })());
  });
}

describe("caption timing command performance", () => {
  it("reports p95 on a 500-caption document", () => {
    const document = createProjectDocument({ cues: [...fixture()] });
    const base = captionEditorReducer(
      createCaptionEditorState(document),
      { type: "setVideoDuration", durationMs: 1_000_000 },
    );
    const proposal = proposeLongCaptionSplit(document.cues[250]);
    expect(proposal.ok).toBe(true);
    if (!proposal.ok) return;

    const setSamples: number[] = [];
    const resetSamples: number[] = [];
    const splitSamples: number[] = [];
    for (let index = 0; index < 100; index += 1) {
      const setStarted = performance.now();
      const changed = captionEditorReducer(base, {
        type: "setCueTiming",
        cueId: "cue-250",
        startMs: 500_100,
        endMs: 501_100,
      });
      setSamples.push(performance.now() - setStarted);

      const resetStarted = performance.now();
      captionEditorReducer(changed, { type: "resetCueTiming", cueId: "cue-250" });
      resetSamples.push(performance.now() - resetStarted);

      const splitStarted = performance.now();
      captionEditorReducer(base, createAutoSplitLongCueCommand(
        "cue-250",
        proposal.pieces.length,
      ));
      splitSamples.push(performance.now() - splitStarted);
    }

    const results = {
      setCueTimingP95Ms: Number(percentile(setSamples, 0.95).toFixed(4)),
      resetCueTimingP95Ms: Number(percentile(resetSamples, 0.95).toFixed(4)),
      autoSplitP95Ms: Number(percentile(splitSamples, 0.95).toFixed(4)),
    };
    console.table(results);
    expect(Object.values(results).every(Number.isFinite)).toBe(true);
  });
});
