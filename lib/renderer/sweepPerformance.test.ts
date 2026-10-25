import { describe, expect, it } from "vitest";

import { DEFAULT_GLOBAL_STYLE, DEFAULT_HIGHLIGHT_SETTINGS } from "@/lib/captions/document";
import { clearCaptionLayoutCacheForTests, paintFrame, type RenderCaption } from "./canvasRenderer";

function context() {
  return {
    fillRect() {}, drawImage() {},
    measureText(text: string) { return { width: Array.from(text).length * 11 }; },
    fillText() {}, strokeText() {}, beginPath() {}, rect() {}, roundRect() {}, fill() {}, clip() {},
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    createLinearGradient() { return { addColorStop() {} }; },
    filter: "none",
  } as unknown as CanvasRenderingContext2D;
}

function p95(values: readonly number[]) {
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
}

const style = {
  ...DEFAULT_GLOBAL_STYLE,
  maxLineWidth: 0.55,
  outlineWidthEm: 0.2,
  shadowBlurEm: 0.24,
  shadowOffsetXEm: 0.05,
  shadowOffsetYEm: 0.08,
  textFill: { mode: "linear-gradient" as const, stops: ["#fff4b0", "#f5c542", "#c98618"] as const, angleDeg: 35 },
  glow: { color: "#ffffff", blurEm: 0.25, strength: 0.8 },
  background: { mode: "box" as const, color: "#000000", opacity: 0.72, paddingEm: 0.45, radiusEm: 0.2 },
};
const text = "දිගු සිංහල උපසිරැසි පේළියක් ක්‍රියාත්මක කිරීම parliament skincare සමඟ දෙවන පේළියට හැරෙයි";
const words = text.split(/\s+/u).map((word, index, all) => ({
  text: word,
  start: index * 6 / all.length,
  end: (index + 1) * 6 / all.length,
}));

function measure(mode: "active-word" | "sweep", time: number, featherEm: number) {
  const target = context();
  const caption: RenderCaption = {
    cueId: "sweep-performance",
    s: 0,
    e: 6,
    t: text,
    words,
    style,
    highlight: { ...DEFAULT_HIGHLIGHT_SETTINGS, mode, featherEm },
  };
  clearCaptionLayoutCacheForTests();
  paintFrame(target, {} as CanvasImageSource, 1_080, 1_920, time, [caption], style, 1_080, 1_920);
  const samples: number[] = [];
  for (let frame = 0; frame < 500; frame += 1) {
    const started = performance.now();
    paintFrame(target, {} as CanvasImageSource, 1_080, 1_920, time, [caption], style, 1_080, 1_920);
    samples.push(performance.now() - started);
  }
  return p95(samples);
}

describe("voice sweep cached-frame performance", () => {
  it("stays inside the 30 and 60 fps budgets at word start, middle, and end", () => {
    const rows: Array<{ point: string; featherEm: number; activeP95Ms: number; sweepP95Ms: number; deltaMs: number }> = [];
    for (const [point, time] of [["start", 0], ["middle", words[0].end / 2], ["end", words[0].end]] as const) {
      const baseline = measure("active-word", time, 0);
      for (const featherEm of [0, 0.25]) {
        const sweep = measure("sweep", time, featherEm);
        const delta = Math.max(0, sweep - baseline);
        rows.push({ point, featherEm, activeP95Ms: baseline, sweepP95Ms: sweep, deltaMs: delta });
        expect(sweep).toBeLessThanOrEqual(13.3);
        expect(delta).toBeLessThanOrEqual(1.7);
      }
    }
    console.table(rows.map((row) => ({
      ...row,
      activeP95Ms: Number(row.activeP95Ms.toFixed(4)),
      sweepP95Ms: Number(row.sweepP95Ms.toFixed(4)),
      deltaMs: Number(row.deltaMs.toFixed(4)),
    })));
  });
});
