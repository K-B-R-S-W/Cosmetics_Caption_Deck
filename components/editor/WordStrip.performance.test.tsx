import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  createProjectDocument,
  toRenderCaptions,
  type CaptionCue,
} from "@/lib/captions";
import { planWordEdit } from "@/lib/captions/wordEditing";
import { clearCaptionLayoutCacheForTests, paintFrame } from "@/lib/renderer/canvasRenderer";
import { WordStrip, layoutWordChips } from "./WordStrip";
import { captionEditingZoom } from "./Timeline";

const ITERATIONS = 120;

function percentile95(values: readonly number[]): number {
  return [...values].sort((left, right) => left - right)[Math.ceil(values.length * 0.95) - 1];
}

function fixture(wordCount: number, text: string): CaptionCue {
  return {
    id: `fixture-${wordCount}`,
    startMs: 0,
    endMs: wordCount * 250,
    text: Array.from({ length: wordCount }, () => text).join(" "),
    words: Array.from({ length: wordCount }, (_, index) => ({
      id: `word-${index}`,
      text,
      startMs: index * 250,
      endMs: (index + 1) * 250 - 20,
      timingSource: "manual" as const,
    })),
  };
}

function measure(operation: () => void): number {
  const samples: number[] = [];
  for (let iteration = 0; iteration < ITERATIONS; iteration += 1) {
    const started = performance.now();
    operation();
    samples.push(performance.now() - started);
  }
  return percentile95(samples);
}

function context(): CanvasRenderingContext2D {
  return {
    fillRect() {}, drawImage() {}, fillText() {}, strokeText() {}, beginPath() {},
    rect() {}, roundRect() {}, fill() {}, clip() {}, save() {}, restore() {},
    translate() {}, scale() {}, rotate() {},
    measureText: (text: string) => ({ width: Array.from(text).length * 10 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    shadowColor: "transparent", shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    filter: "none", globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 0,
    textAlign: "center", textBaseline: "middle", font: "",
  } as unknown as CanvasRenderingContext2D;
}

function paintEditedPreview(
  target: CanvasRenderingContext2D,
  cue: CaptionCue,
): void {
  const plan = planWordEdit(cue, "word-20", { type: "move", deltaMs: 5 });
  const document = createProjectDocument({ cues: [{ ...cue, words: [...plan.words] }] });
  paintFrame(target, {} as CanvasImageSource, 1_080, 1_920, 2,
    toRenderCaptions(document), document.globalStyle, 1_080, 1_920);
}

describe("word strip performance", () => {
  it("reports drag planning, coalesced preview preparation, and selection render p95", () => {
    const words40 = fixture(40, "caption");
    const sinhala = fixture(40, "පාර්ලිමේන්තුවේ");
    const props = {
      pixelsPerMs: 0.3,
      durationMs: 10_000,
      playheadMs: 2_000,
      onSeek: () => undefined,
      onPreview: () => undefined,
      onCommit: () => null,
      onReset: () => undefined,
    };
    const englishDocument = createProjectDocument({ cues: [words40] });
    const sinhalaDocument = createProjectDocument({ cues: [sinhala] });
    const target = context();
    clearCaptionLayoutCacheForTests();
    paintFrame(target, {} as CanvasImageSource, 1_080, 1_920, 2,
      toRenderCaptions(englishDocument), englishDocument.globalStyle, 1_080, 1_920);
    paintFrame(target, {} as CanvasImageSource, 1_080, 1_920, 2,
      toRenderCaptions(sinhalaDocument), sinhalaDocument.globalStyle, 1_080, 1_920);
    const p95Ms = {
      zoomToCaption: measure(() => { captionEditingZoom(words40, 1); }),
      dragPlan40Words: measure(() => {
        planWordEdit(words40, "word-20", { type: "move", deltaMs: 5 });
      }),
      dragPlanLongSinhala: measure(() => {
        planWordEdit(sinhala, "word-20", { type: "move", deltaMs: 5 });
      }),
      coalescedPreviewPreparation: measure(() => {
        const plan = planWordEdit(sinhala, "word-20", { type: "move", deltaMs: 5 });
        layoutWordChips(plan.words, props.pixelsPerMs);
      }),
      dragFrame40Words: measure(() => {
        paintEditedPreview(target, words40);
      }),
      dragFrameLongSinhala: measure(() => {
        paintEditedPreview(target, sinhala);
      }),
      stripRenderNoSelection: measure(() => {
        renderToStaticMarkup(<WordStrip {...props} cue={null} />);
      }),
      stripRender40Words: measure(() => {
        renderToStaticMarkup(<WordStrip {...props} cue={words40} />);
      }),
      stripRenderLongSinhala: measure(() => {
        renderToStaticMarkup(<WordStrip {...props} cue={sinhala} />);
      }),
      cachedFrame40Words: measure(() => {
        paintFrame(target, {} as CanvasImageSource, 1_080, 1_920, 2,
          toRenderCaptions(englishDocument), englishDocument.globalStyle, 1_080, 1_920);
      }),
      cachedFrameLongSinhala: measure(() => {
        paintFrame(target, {} as CanvasImageSource, 1_080, 1_920, 2,
          toRenderCaptions(sinhalaDocument), sinhalaDocument.globalStyle, 1_080, 1_920);
      }),
    };
    console.info("WORD_STRIP_4B3B_BENCHMARK", JSON.stringify({
      iterations: ITERATIONS,
      words: 40,
      p95Ms,
    }));
    expect(Object.values(p95Ms).every(Number.isFinite)).toBe(true);
    expect(p95Ms.dragPlan40Words).toBeLessThan(5);
    expect(p95Ms.dragPlanLongSinhala).toBeLessThan(5);
    expect(p95Ms.coalescedPreviewPreparation).toBeLessThan(5);
    expect(p95Ms.dragFrame40Words).toBeLessThan(13.3);
    expect(p95Ms.dragFrameLongSinhala).toBeLessThan(13.3);
    expect(p95Ms.cachedFrame40Words).toBeLessThan(13.3);
    expect(p95Ms.cachedFrameLongSinhala).toBeLessThan(13.3);
  });
});
