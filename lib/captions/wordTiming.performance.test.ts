import { describe, expect, it } from "vitest";

import { captionEditorReducer, createCaptionEditorState } from "./commands";
import { createProjectDocument, toRenderCaptions, type CaptionCue } from "./document";

const ITERATIONS = 120;
const CONTENDED_SUITE_CEILING_MS = 50;

function p95(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
}

function measure(operation: () => void): number {
  for (let index = 0; index < 20; index += 1) operation();
  return p95(Array.from({ length: ITERATIONS }, () => {
    const started = performance.now();
    operation();
    return performance.now() - started;
  }));
}

function fixture(): CaptionCue[] {
  return Array.from({ length: 500 }, (_, index) => {
    const startMs = index * 600;
    return {
      id: `cue-${index}`,
      startMs,
      endMs: startMs + 500,
      text: "one two three four",
      words: Array.from({ length: 4 }, (__, wordIndex) => ({
        id: `cue-${index}-word-${wordIndex}`,
        text: ["one", "two", "three", "four"][wordIndex],
        startMs: startMs + wordIndex * 125,
        endMs: startMs + (wordIndex + 1) * 125,
        timingSource: "provider" as const,
      })),
    };
  });
}

describe("word timing performance", () => {
  it("reports render-adapter and slider repaint p95 on 500 captions", () => {
    const cues = fixture();
    const identity = createProjectDocument({ cues, wordTiming: { offsetMs: 0, speed: 1 } });
    const adjusted = createProjectDocument({ cues, wordTiming: { offsetMs: 200, speed: 0.8 } });
    const state = createCaptionEditorState(identity);
    const operations = {
      identityToRenderCaptions: () => toRenderCaptions(identity),
      adjustedToRenderCaptions: () => toRenderCaptions(adjusted),
      sliderCommandAndRepaint: () => {
        const changed = captionEditorReducer(state, {
          type: "setGlobalWordTiming",
          wordTiming: { offsetMs: 200, speed: 0.8 },
          interactionId: "benchmark-drag",
        });
        toRenderCaptions(changed.present);
      },
    };
    const results = Object.fromEntries(
      Object.entries(operations).map(([name, operation]) => [name, measure(operation)]),
    );
    console.info("WORD_TIMING_BENCHMARK", JSON.stringify({
      captions: cues.length,
      words: cues.reduce((sum, cue) => sum + cue.words.length, 0),
      iterations: ITERATIONS,
      p95Ms: results,
    }));
    for (const value of Object.values(results)) {
      expect(value).toBeLessThan(CONTENDED_SUITE_CEILING_MS);
    }
  });
});
