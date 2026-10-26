import { describe, expect, it } from "vitest";

import { captionEditorReducer, createCaptionEditorState } from "./commands";
import { createProjectDocument, type CaptionCue } from "./document";
import { planWordEdit } from "./wordEditing";
import { deriveSpeechEdges } from "@/lib/media/snapEdges";

const ITERATIONS = 120;
const CONTENDED_CEILING_MS = 50;

function percentile95(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
}

function measure(operation: () => void): number {
  for (let index = 0; index < 20; index += 1) operation();
  return percentile95(Array.from({ length: ITERATIONS }, () => {
    const started = performance.now();
    operation();
    return performance.now() - started;
  }));
}

function makeCue(id: string, startMs: number, wordCount: number, manual = true): CaptionCue {
  const durationMs = Math.max(1_000, wordCount * 80);
  return {
    id,
    startMs,
    endMs: startMs + durationMs,
    text: Array.from({ length: wordCount }, (_, index) => `word${index}`).join(" "),
    words: Array.from({ length: wordCount }, (_, index) => ({
      id: `${id}-word-${index}`,
      text: `word${index}`,
      startMs: startMs + Math.round(durationMs * index / wordCount),
      endMs: startMs + Math.round(durationMs * (index + 1) / wordCount),
      timingSource: manual ? "manual" as const : "approximate" as const,
    })),
  };
}

describe("word editing performance", () => {
  it("reports word edit, cue mapping and 10-minute speech-edge p95", () => {
    const cues = Array.from({ length: 500 }, (_, index) => makeCue(`cue-${index}`, index * 1_200, 10));
    const document = createProjectDocument({ cues });
    const editor = { ...createCaptionEditorState(document), videoDurationMs: 700_000 };
    const approximateDocument = createProjectDocument({
      cues: cues.map((cue) => ({
        ...cue,
        words: cue.words.map((word) => ({ ...word, timingSource: "approximate" as const })),
      })),
    });
    const approximateEditor = {
      ...createCaptionEditorState(approximateDocument),
      videoDurationMs: 700_000,
    };
    const target = cues[250];
    const fortyWords = makeCue("forty", 0, 40);
    const peaks = {
      durationMs: 600_000,
      bucketCount: 8_192,
      values: Float32Array.from({ length: 16_384 }, (_, index) =>
        Math.floor(index / 2) % 20 < 12 ? (index % 2 === 0 ? -0.2 : 0.2) : 0),
    };
    let identity = 0;
    const results = {
      planWordEdit500Document: measure(() => {
        identity += document.cues.length;
        planWordEdit(target, target.words[4].id, {
          type: "boundary", timeMs: target.words[4].endMs + 1,
        });
      }),
      planWordEdit40Words: measure(() =>
        planWordEdit(fortyWords, fortyWords.words[20].id, {
          type: "boundary", timeMs: fortyWords.words[20].endMs + 1,
        })),
      setWordTiming500Document: measure(() => captionEditorReducer(editor, {
        type: "setWordTiming",
        cueId: target.id,
        wordId: target.words[4].id,
        edit: { type: "boundary", timeMs: target.words[4].endMs + 1 },
      })),
      moveCueApproximateBaseline500Document: measure(() => captionEditorReducer(
        approximateEditor,
        { type: "moveCue", cueId: target.id, deltaMs: 1 },
      )),
      moveCueManualWords500Document: measure(() => captionEditorReducer(editor, {
        type: "moveCue", cueId: target.id, deltaMs: 1,
      })),
      resizeCueApproximateBaseline500Document: measure(() => captionEditorReducer(
        approximateEditor,
        { type: "resizeCue", cueId: target.id, edge: "end", timeMs: target.endMs + 1 },
      )),
      resizeCueManualWords500Document: measure(() => captionEditorReducer(editor, {
        type: "resizeCue", cueId: target.id, edge: "end", timeMs: target.endMs + 1,
      })),
      snapEdgesTenMinutes: measure(() => deriveSpeechEdges(peaks, {})),
    };
    console.info("WORD_EDIT_4B3A_BENCHMARK", JSON.stringify({
      captions: cues.length,
      longCaptionWords: fortyWords.words.length,
      iterations: ITERATIONS,
      p95Ms: results,
    }));
    expect(identity).toBeGreaterThan(0);
    for (const value of Object.values(results)) expect(value).toBeLessThan(CONTENDED_CEILING_MS);
  });
});
