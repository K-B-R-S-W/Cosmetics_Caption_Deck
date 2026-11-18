import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_GLOBAL_STYLE,
  createProjectDocument,
  fromTranscriptionResult,
  toRenderCaptions,
} from "@/lib/captions";
import {
  clearCaptionLayoutCacheForTests,
  clampScriptSizeScale,
  paintFrame,
  prepareCaptionLayout,
  type RenderCaption,
  type RenderStyle,
} from "./canvasRenderer";

const MIXED_TEXT = "I am සතුටින් ඉන්නවා";

function measureContext() {
  const calls = {
    fillText: [] as Array<{ text: string; x: number; y: number }>,
    strokeText: [] as Array<{ text: string; x: number; y: number }>,
  };
  const context = {
    font: "",
    textAlign: "left",
    textBaseline: "middle",
    lineJoin: "round",
    lineWidth: 0,
    strokeStyle: "",
    fillStyle: "",
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    filter: "none",
    globalAlpha: 1,
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * 10 })),
    fillText: vi.fn((text: string, x: number, y: number) => {
      calls.fillText.push({ text, x, y });
    }),
    strokeText: vi.fn((text: string, x: number, y: number) => {
      calls.strokeText.push({ text, x, y });
    }),
    beginPath: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    clip: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  } as unknown as CanvasRenderingContext2D;
  return { context, calls };
}

function scaledStyle(
  sinhalaSizeScale: number,
  latinSizeScale: number,
): RenderStyle {
  return {
    ...DEFAULT_GLOBAL_STYLE,
    fontSize: 0.055,
    maxLineWidth: 0.9,
    sinhalaSizeScale,
    latinSizeScale,
  };
}

function caption(overrides: Partial<RenderCaption> = {}): RenderCaption {
  return {
    cueId: "scale-cue",
    s: 0,
    e: 3,
    t: MIXED_TEXT,
    words: [
      { text: "I", start: 0, end: 0.3 },
      { text: "am", start: 0.3, end: 0.6 },
      { text: "සතුටින්", start: 0.6, end: 1.4 },
      { text: "ඉන්නවා", start: 1.4, end: 2.2 },
    ],
    style: scaledStyle(1.2, 0.8),
    ...overrides,
  };
}

describe("per-script size multipliers", () => {
  it("renders pixel-identically when the scales are absent or exactly 1", () => {
    const style = { ...DEFAULT_GLOBAL_STYLE, fontSize: 0.055 };
    const render = (renderStyle: RenderStyle) => {
      clearCaptionLayoutCacheForTests();
      const { context, calls } = measureContext();
      paintFrame(
        context,
        {} as CanvasImageSource,
        1_000,
        1_000,
        1,
        [caption({ style: renderStyle })],
        renderStyle,
        1_000,
        1_000,
      );
      return calls;
    };
    expect(render({ ...style, sinhalaSizeScale: 1, latinSizeScale: 1 }))
      .toEqual(render(style));

    clearCaptionLayoutCacheForTests();
    const { context } = measureContext();
    expect(prepareCaptionLayout(context, MIXED_TEXT, 1_000, {
      ...style,
      sinhalaSizeScale: 1,
      latinSizeScale: 1,
    })).toEqual(prepareCaptionLayout(context, MIXED_TEXT, 1_000, style));
  });

  it("scales Sinhala runs up and English runs down on one baseline", () => {
    clearCaptionLayoutCacheForTests();
    const { context, calls } = measureContext();
    const style = scaledStyle(1.2, 0.8);
    const layout = prepareCaptionLayout(context, MIXED_TEXT, 1_000, style);
    const basePx = Math.round(1_000 * style.fontSize!);
    const sinhala = layout.lines.flatMap((line) => line.runs)
      .filter((run) => run.script === "sinhala");
    const latin = layout.lines.flatMap((line) => line.runs)
      .filter((run) => run.script === "latin");
    expect(sinhala.length).toBeGreaterThan(0);
    expect(latin.length).toBeGreaterThan(0);
    expect(new Set(sinhala.map((run) => run.fontSizePx)))
      .toEqual(new Set([Math.round(basePx * 1.2)]));
    expect(new Set(latin.map((run) => run.fontSizePx)))
      .toEqual(new Set([Math.round(basePx * 0.8)]));
    expect(layout.lines[0].fontSizePx).toBe(Math.round(basePx * 1.2));
    expect(layout.lines[0].heightPx).toBe(
      Math.round(basePx * 1.2) * (style.lineHeight ?? 1.35),
    );

    paintFrame(
      context,
      {} as CanvasImageSource,
      1_000,
      1_000,
      1,
      [caption({ style })],
      style,
      1_000,
      1_000,
    );
    const ys = [...calls.fillText, ...calls.strokeText].map((call) => call.y);
    expect(new Set(ys).size).toBe(1);
  });

  it("wraps a long mixed caption within the configured width", () => {
    clearCaptionLayoutCacheForTests();
    const { context } = measureContext();
    const style = scaledStyle(1.2, 0.8);
    const text = "I am සතුටින් ඉන්නවා today and tomorrow with more words to wrap";
    const layout = prepareCaptionLayout(context, text, 500, style);
    expect(layout.lines.length).toBeGreaterThan(1);
    for (const line of layout.lines) {
      expect(line.width).toBeLessThanOrEqual(layout.maxWidthPx + 1e-6);
      expect(line.heightPx).toBe(
        line.fontSizePx * (style.lineHeight ?? 1.35),
      );
    }
  });

  it("uses the Sinhala multiplier for legacy FM Sinhala runs", () => {
    clearCaptionLayoutCacheForTests();
    const { context } = measureContext();
    const style: RenderStyle = {
      ...scaledStyle(1.2, 0.8),
      sinhalaRendering: "fm-abhaya",
      sinhalaFontFamily: "fm-abhaya",
    };
    const layout = prepareCaptionLayout(context, "අද abc", 1_000, style);
    const basePx = Math.round(1_000 * style.fontSize!);
    const sinhala = layout.lines.flatMap((line) => line.runs)
      .filter((run) => run.script === "sinhala");
    const latin = layout.lines.flatMap((line) => line.runs)
      .filter((run) => run.script === "latin");
    expect(sinhala.length).toBeGreaterThan(0);
    expect(latin.length).toBeGreaterThan(0);
    expect(sinhala.every((run) => run.fontSizePx === Math.round(basePx * 1.2)))
      .toBe(true);
    expect(latin.every((run) => run.fontSizePx === Math.round(basePx * 0.8)))
      .toBe(true);
  });

  it("applies a scale override to only the selected caption", () => {
    const cues = fromTranscriptionResult(
      [{ s: 0, e: 2, t: MIXED_TEXT }, { s: 2, e: 4, t: MIXED_TEXT }],
      (() => { let id = 0; return () => `scale-${++id}`; })(),
    );
    cues[0].styleOverride = { sinhalaSizeScale: 1.4, latinSizeScale: 0.6 };
    const document = createProjectDocument({
      cues,
      globalStyle: { ...DEFAULT_GLOBAL_STYLE, sinhalaSizeScale: 1.1, latinSizeScale: 0.9 },
    });
    const rendered = toRenderCaptions(document);
    expect(rendered[0].style?.sinhalaSizeScale).toBe(1.4);
    expect(rendered[0].style?.latinSizeScale).toBe(0.6);
    expect(rendered[1].style?.sinhalaSizeScale).toBe(1.1);
    expect(rendered[1].style?.latinSizeScale).toBe(0.9);

    const { context } = measureContext();
    clearCaptionLayoutCacheForTests();
    const first = prepareCaptionLayout(context, MIXED_TEXT, 1_000, rendered[0].style!);
    const second = prepareCaptionLayout(context, MIXED_TEXT, 1_000, rendered[1].style!);
    const sizeFor = (
      layout: ReturnType<typeof prepareCaptionLayout>,
      script: "sinhala" | "latin",
    ) => layout.lines.flatMap((line) => line.runs)
      .find((run) => run.script === script)!.fontSizePx;
    expect(sizeFor(first, "sinhala")).toBeGreaterThan(sizeFor(second, "sinhala"));
    expect(sizeFor(first, "latin")).toBeLessThan(sizeFor(second, "latin"));
  });

  it("clamps render-time scales into 60%-160% and defaults non-finite values", () => {
    expect(clampScriptSizeScale(undefined)).toBe(1);
    expect(clampScriptSizeScale(Number.NaN)).toBe(1);
    expect(clampScriptSizeScale(5)).toBe(1.6);
    expect(clampScriptSizeScale(0.1)).toBe(0.6);

    clearCaptionLayoutCacheForTests();
    const { context } = measureContext();
    const basePx = Math.round(1_000 * 0.055);
    const high = prepareCaptionLayout(context, MIXED_TEXT, 1_000, scaledStyle(5, 5));
    expect(high.lines[0].fontSizePx).toBe(Math.round(basePx * 1.6));
    const low = prepareCaptionLayout(context, MIXED_TEXT, 1_000, scaledStyle(0.1, 0.1));
    expect(low.lines[0].fontSizePx).toBe(Math.round(basePx * 0.6));
  });
});
