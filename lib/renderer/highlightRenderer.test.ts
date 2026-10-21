import { describe, expect, it, vi } from "vitest";

import {
  clearCaptionLayoutCacheForTests,
  paintFrame,
  prepareCaptionLayout,
  selectActiveWordIndex,
  type RenderCaption,
  type RenderHighlightSettings,
  type RenderStyle,
} from "./canvasRenderer";

const style: RenderStyle = {
  lay: "over",
  fs: 0.08,
  fc: "white",
  sc: "black",
  sw: 0,
  bold: true,
  bar: 0.2,
  pill: false,
  fontFamily: "noto-sans-sinhala",
  fontSize: 0.08,
  fontWeight: 700,
  letterSpacingEm: 0,
  lineHeight: 1.2,
  alignment: "center",
  fillColor: "white",
  outlineWidthEm: 0,
  shadowBlurEm: 0,
  shadowOffsetXEm: 0,
  shadowOffsetYEm: 0,
  maxLineWidth: 0.45,
  background: {
    mode: "none",
    color: "black",
    opacity: 0.5,
    paddingEm: 0,
    radiusEm: 0,
  },
  placement: {
    x: 0.5,
    y: 0.72,
    clampToFrame: true,
    snapToSafeZone: false,
  },
};

const highlight: RenderHighlightSettings = {
  enabled: true,
  activeWordTextColor: "orange",
  activeWordBox: {
    enabled: true,
    fillColor: "gold",
    textColor: "black",
    opacity: 0.8,
    paddingEm: 0.2,
    radiusEm: 0.15,
  },
};

function context() {
  const fillStyles: unknown[] = [];
  let fillStyle: unknown;
  const target = {
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * 10 })),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
  };
  Object.defineProperty(target, "fillStyle", {
    get: () => fillStyle,
    set: (value) => {
      fillStyle = value;
      fillStyles.push(value);
    },
  });
  return {
    target: target as unknown as CanvasRenderingContext2D,
    fillStyles,
  };
}

const caption: RenderCaption = {
  s: 0,
  e: 3,
  t: "ක්‍රීම mixed words",
  style,
  highlight,
  words: [
    { text: "ක්‍රීම", start: 0, end: 1 },
    { text: "mixed", start: 1, end: 2 },
    { text: "words", start: 2, end: 3 },
  ],
};

describe("active-word highlighting", () => {
  it("selects words with inclusive starts and exclusive ends", () => {
    expect(selectActiveWordIndex(caption.words, 0)).toBe(0);
    expect(selectActiveWordIndex(caption.words, 0.999)).toBe(0);
    expect(selectActiveWordIndex(caption.words, 1)).toBe(1);
    expect(selectActiveWordIndex(caption.words, 2)).toBe(2);
    expect(selectActiveWordIndex(caption.words, 3)).toBeNull();
    expect(selectActiveWordIndex([
      { text: "one", start: 0, end: 0.5 },
      { text: "two", start: 0.7, end: 1 },
    ], 0.6)).toBeNull();
  });

  it("wraps only between intact Sinhala and mixed-language tokens", () => {
    clearCaptionLayoutCacheForTests();
    const { target } = context();
    const layout = prepareCaptionLayout(
      target,
      "ක්‍රීම‍ සිංහල mixed text",
      300,
      { ...style, maxLineWidth: 0.25 },
    );
    expect(layout.lines.length).toBeGreaterThan(1);
    expect(layout.lines.flatMap((line) => line.words.map((word) => word.text)))
      .toEqual(["ක්‍රීම‍", "සිංහල", "mixed", "text"]);
  });

  it("draws the active box inside the clamped caption bounds", () => {
    clearCaptionLayoutCacheForTests();
    const { target, fillStyles } = context();
    const result = paintFrame(
      target,
      {} as CanvasImageSource,
      300,
      500,
      1.5,
      [caption],
      style,
      300,
      500,
    );
    const box = vi.mocked(target.roundRect).mock.calls[0];
    const bounds = result.captionPlacement!.bounds;
    expect(box[0]).toBeGreaterThanOrEqual(bounds.left);
    expect(box[1]).toBeGreaterThanOrEqual(bounds.top);
    expect(box[0] + box[2]).toBeLessThanOrEqual(bounds.right);
    expect(box[1] + box[3]).toBeLessThanOrEqual(bounds.bottom);
    expect(fillStyles).toContain("gold");
    expect(fillStyles).toContain("black");
  });

  it("uses normal text and no active box when no word is active", () => {
    const { target, fillStyles } = context();
    paintFrame(target, {} as CanvasImageSource, 300, 500, 3, [{
      ...caption,
      e: 4,
    }], style, 300, 500);
    expect(target.roundRect).not.toHaveBeenCalled();
    expect(fillStyles).not.toContain("gold");
    expect(fillStyles).toContain("white");
  });

  it.each([0.25, 1.25, 2.25])(
    "uses identical preview/export draw coordinates at %ss",
    (time) => {
      const preview = context();
      const exported = context();
      const previewResult = paintFrame(
        preview.target,
        {} as CanvasImageSource,
        1_080,
        1_920,
        time,
        [caption],
        style,
        1_080,
        1_920,
      );
      const exportResult = paintFrame(
        exported.target,
        {} as CanvasImageSource,
        1_080,
        1_920,
        time,
        [caption],
        style,
        1_080,
        1_920,
      );
      expect(vi.mocked(exported.target.fillText).mock.calls)
        .toEqual(vi.mocked(preview.target.fillText).mock.calls);
      expect(vi.mocked(exported.target.roundRect).mock.calls)
        .toEqual(vi.mocked(preview.target.roundRect).mock.calls);
      expect(exportResult).toEqual(previewResult);
    },
  );

  it("reuses cached measurements across a 300-frame render", () => {
    clearCaptionLayoutCacheForTests();
    const { target } = context();
    paintFrame(target, {} as CanvasImageSource, 540, 960, 0, [caption], style, 540, 960);
    const measurements = vi.mocked(target.measureText).mock.calls.length;
    const started = performance.now();
    for (let frame = 1; frame <= 300; frame += 1) {
      paintFrame(
        target,
        {} as CanvasImageSource,
        540,
        960,
        frame / 100,
        [caption],
        style,
        540,
        960,
      );
    }
    expect(vi.mocked(target.measureText)).toHaveBeenCalledTimes(measurements);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
