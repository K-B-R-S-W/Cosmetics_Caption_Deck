import { describe, expect, it } from "vitest";

import { DEFAULT_GLOBAL_STYLE } from "@/lib/captions/document";
import type { CaptionTransitionEffect } from "@/lib/captions/transitions";
import {
  clearCaptionLayoutCacheForTests,
  paintFrame,
  resetCanvasFilterSupportForTests,
  type RenderCaption,
} from "./canvasRenderer";

function context(filterSupported: boolean) {
  const target = {
    fillRect() {}, drawImage() {},
    measureText(text: string) { return { width: Array.from(text).length * 11 }; },
    fillText() {}, strokeText() {}, beginPath() {}, rect() {}, roundRect() {}, fill() {},
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
  } as unknown as CanvasRenderingContext2D;
  if (filterSupported) target.filter = "none";
  return target;
}

function percentile95(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

function measure(
  effect: CaptionTransitionEffect,
  speed: number,
  filterSupported: boolean,
): number {
  resetCanvasFilterSupportForTests();
  const target = context(filterSupported);
  const style = {
    ...DEFAULT_GLOBAL_STYLE,
    maxLineWidth: 0.52,
    outlineWidthEm: 0.2,
    shadowBlurEm: 0.24,
    shadowOffsetXEm: 0.05,
    shadowOffsetYEm: 0.08,
    glow: { color: "#ffffff", blurEm: 0.25, strength: 0.8 },
    background: { mode: "box" as const, color: "#000000", opacity: 0.72, paddingEm: 0.45, radiusEm: 0.2 },
  };
  const caption: RenderCaption = {
    cueId: "stage3b-performance-cue",
    s: 0,
    e: 4,
    t: "දිගු සිංහල උපසිරැසි පේළියක් skincare සමඟ දෙවන පේළියට හැරෙයි",
    transition: { effect, entranceDurationMs: 1_200, speed },
  };
  clearCaptionLayoutCacheForTests();
  paintFrame(target, {} as CanvasImageSource, 1_080, 1_920, 0.25, [caption], style, 1_080, 1_920);
  const samples: number[] = [];
  for (let frame = 0; frame < 400; frame += 1) {
    const started = performance.now();
    paintFrame(target, {} as CanvasImageSource, 1_080, 1_920, 0.25, [caption], style, 1_080, 1_920);
    samples.push(performance.now() - started);
  }
  return percentile95(samples);
}

describe("Stage 3B transition cached-frame performance", () => {
  it("keeps blur, glitch, and the unsupported-filter fallback inside both frame budgets", () => {
    const rows: Array<{
      effect: string;
      speed: number;
      filter: "supported" | "fallback";
      p95Ms: number;
      deltaMs: number;
    }> = [];
    for (const speed of [0.5, 1, 2]) {
      const baseline = measure("none", speed, true);
      for (const [effect, filterSupported] of [
        ["blur-in", true],
        ["blur-in", false],
        ["glitch", true],
      ] as const) {
        const p95Ms = measure(effect, speed, filterSupported);
        const deltaMs = p95Ms - baseline;
        rows.push({
          effect,
          speed,
          filter: filterSupported ? "supported" : "fallback",
          p95Ms,
          deltaMs,
        });
        expect(p95Ms).toBeLessThanOrEqual(13.3);
        expect(deltaMs).toBeLessThanOrEqual(1.7);
      }
    }
    console.table(rows.map((row) => ({
      ...row,
      p95Ms: Number(row.p95Ms.toFixed(4)),
      deltaMs: Number(row.deltaMs.toFixed(4)),
    })));
  });
});
