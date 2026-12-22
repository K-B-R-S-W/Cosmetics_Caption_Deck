import { describe, expect, it, vi } from "vitest";

import {
  clearCaptionLayoutCacheForTests,
  paintFrame,
  paintSafeZone,
  prepareCaptionLayout,
  type RenderStyle,
} from "./canvasRenderer";

const style: RenderStyle = {
  lay: "over", fs: 0.1, fc: "white", sc: "black", sw: 0.1,
  bold: true, bar: 0.2, pill: false,
  fontFamily: "inter", fontSize: 0.1, fontWeight: 700,
  italic: false, letterSpacingEm: 0, lineHeight: 1.2, alignment: "center",
  fillColor: "#ffffff", outlineColor: "#000000", outlineWidthEm: 0.1,
  shadowColor: "#000000", shadowBlurEm: 0.1, shadowOffsetXEm: 0,
  shadowOffsetYEm: 0, maxLineWidth: 0.8,
  background: { mode: "none", color: "#000000", opacity: 0.5, paddingEm: 0.4, radiusEm: 0.2 },
};

function rendererContext() {
  return {
    fillRect: vi.fn(), drawImage: vi.fn(), measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    fillText: vi.fn(), strokeText: vi.fn(), beginPath: vi.fn(), rect: vi.fn(),
    roundRect: vi.fn(), fill: vi.fn(), save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), scale: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

describe("paintSafeZone", () => {
  it("draws the planned safe-zone boundaries at exact output pixels", () => {
    const context = {
      save: vi.fn(),
      restore: vi.fn(),
      setLineDash: vi.fn(),
      strokeRect: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    paintSafeZone(context, 1_000, 2_000);

    expect(context.strokeRect).toHaveBeenCalledWith(40, 160, 820, 1_400);
    expect(context.fillRect).toHaveBeenNthCalledWith(1, 860, 160, 140, 1_400);
    expect(context.fillRect).toHaveBeenNthCalledWith(2, 0, 1_560, 1_000, 440);
    expect(context.save).toHaveBeenCalledOnce();
    expect(context.restore).toHaveBeenCalledOnce();
  });

  it.each([
    [1_000, 1_000, [80, 100, 840, 800], "1:1 Safe Area"],
    [1_600, 900, [80, 72, 1_440, 756], "16:9 Safe Area"],
  ] as const)("draws the named %sx%s approved safe zone", (
    width,
    height,
    rectangle,
    label,
  ) => {
    const context = {
      save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(),
      strokeRect: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    paintSafeZone(context, width, height);
    expect(context.strokeRect).toHaveBeenCalledWith(...rectangle);
    expect(context.fillText).toHaveBeenCalledWith(
      label,
      width / 2,
      expect.any(Number),
    );
  });
});

describe("caption style renderer", () => {
  it.each([
    ["English text", ["Inter"]],
    ["සිංහල පාඨය", ["Noto Sans Sinhala"]],
    ["සිංහල Caption", ["Noto Sans Sinhala", "Inter"]],
  ])("prepares grapheme-safe script runs for %s", (text, families) => {
    clearCaptionLayoutCacheForTests();
    const layout = prepareCaptionLayout(rendererContext(), text, 1_000, style);
    expect([...new Set(layout.lines.flatMap((line) => line.runs.map((run) => run.family)))])
      .toEqual(families);
    expect(layout.lines.flatMap((line) => line.runs).map((run) => run.text).join(""))
      .toBe(text);
  });

  it.each([
    ["ප්\u200dරශ්න", ["ප්\u200dර", "ශ්", "න"]],
    ["ක්\u200dරීම්", ["ක්\u200dරී", "ම්"]],
    ["ව්\u200dයායාම", ["ව්\u200dයා", "යා", "ම"]],
    ["ක්\u200dෂණ", ["ක්\u200dෂ", "ණ"]],
    ["ප්\u200dර\u200dය", ["ප්\u200dර\u200dය"]],
  ])("keeps a ZWJ-joined Sinhala letter in one drawn piece: %s", (text, clusters) => {
    clearCaptionLayoutCacheForTests();
    const context = rendererContext();
    const layout = prepareCaptionLayout(context, text, 1_000, style);
    const runs = layout.lines.flatMap((line) => line.runs);
    expect(runs.flatMap((run) => run.clusters.map((cluster) => cluster.text))).toEqual(clusters);

    paintFrame(context, {} as CanvasImageSource, 1_000, 1_000, 0, [{ s: 0, e: 1, t: text }], style, 1_000, 1_000);
    const drawn = vi.mocked(context.fillText).mock.calls.map(([value]) => value);
    expect(drawn).toEqual(expect.arrayContaining(clusters));
    expect(drawn.some((value) => value.endsWith("\u200d"))).toBe(false);
  });

  it("draws a bigger word bigger and widens the line (Smart Styles)", () => {
    clearCaptionLayoutCacheForTests();
    const plain = prepareCaptionLayout(rendererContext(), "big deal today", 1_000, style);
    const emphasised = prepareCaptionLayout(rendererContext(), "big deal today", 1_000, style, [1.5, 1, 1]);
    const words = emphasised.lines.flatMap((line) => line.words);
    expect(words[0].fontSizePx).toBeGreaterThan(words[1].fontSizePx);
    expect(words[1].fontSizePx).toBe(plain.lines[0].words[1].fontSizePx);
    // The test's fake font ignores size, so check the line is the sum of its words instead.
    expect(emphasised.lines[0].width).toBe(words.reduce((sum, word) => sum + word.leadingSpaceWidth + word.width, 0));
    expect(emphasised.lines[0].fontSizePx).toBe(words[0].fontSizePx);
  });

  it("does not change the layout when every scale is 1", () => {
    clearCaptionLayoutCacheForTests();
    const plain = prepareCaptionLayout(rendererContext(), "big deal today", 1_000, style);
    clearCaptionLayoutCacheForTests();
    const same = prepareCaptionLayout(rendererContext(), "big deal today", 1_000, style, [1, 1, 1]);
    expect(same).toEqual(plain);
  });

  it("caches measured wrapping instead of recomputing each frame", () => {
    clearCaptionLayoutCacheForTests();
    const context = rendererContext();
    prepareCaptionLayout(context, "සිංහල mixed text", 1_000, style);
    const firstCount = vi.mocked(context.measureText).mock.calls.length;
    prepareCaptionLayout(context, "සිංහල mixed text", 1_000, style);
    expect(vi.mocked(context.measureText)).toHaveBeenCalledTimes(firstCount);
  });

  it("maps the legacy single Noto setting to separate default script fonts", () => {
    clearCaptionLayoutCacheForTests();
    const layout = prepareCaptionLayout(rendererContext(), "සිංහල English", 1_000, {
      ...style,
      fontFamily: "noto-sans-sinhala",
    });
    expect([...new Set(layout.lines.flatMap((line) => line.runs).map((run) => run.family))])
      .toEqual(["Noto Sans Sinhala", "Inter"]);
  });

  it("uses independently selected English and Sinhala families without synthetic weight", () => {
    clearCaptionLayoutCacheForTests();
    const target = rendererContext();
    const assignedFonts: string[] = [];
    Object.defineProperty(target, "font", {
      configurable: true,
      get: () => assignedFonts.at(-1) ?? "",
      set: (value: string) => { assignedFonts.push(value); },
    });
    const layout = prepareCaptionLayout(target, "සිංහල English", 1_000, {
      ...style,
      fontFamily: "bebas-neue",
      sinhalaFontFamily: "gemunu-libre",
      fontWeight: 700,
    });
    expect([...new Set(layout.lines.flatMap((line) => line.runs).map((run) => run.family))])
      .toEqual(["CaptionDeck Gemunu Libre", "CaptionDeck Bebas Neue"]);
    expect(assignedFonts.some((font) => font.startsWith("400 ") && font.includes("CaptionDeck Bebas Neue")))
      .toBe(true);
    expect(assignedFonts.some((font) => font.startsWith("700 ") && font.includes("CaptionDeck Gemunu Libre")))
      .toBe(true);
  });

  it("applies every resolved paint property through the shared frame path", () => {
    clearCaptionLayoutCacheForTests();
    const context = rendererContext();
    const styled = {
      ...style,
      alignment: "right" as const,
      fillColor: "#123456",
      outlineColor: "#654321",
      outlineWidthEm: 0.2,
      shadowColor: "#111111",
      shadowBlurEm: 0.3,
      shadowOffsetXEm: 0.1,
      shadowOffsetYEm: 0.2,
      background: { mode: "pill" as const, color: "#222222", opacity: 0.4, paddingEm: 0.5, radiusEm: 0.3 },
    };
    paintFrame(context, {} as CanvasImageSource, 1_000, 500, 0, [
      { s: 0, e: 1, t: "සිංහල English", style: styled },
    ], style, 1_000, 500);
    expect(context.fillStyle).toBe("#123456");
    expect(context.strokeStyle).toBe("#654321");
    expect(context.lineWidth).toBe(20);
    expect(context.shadowBlur).toBe(0);
    expect(context.roundRect).toHaveBeenCalled();
    expect(context.fillText).toHaveBeenCalled();
  });

  it("returns an explicit warning without moving a caption outside the safe zone", () => {
    const context = rendererContext();
    const result = paintFrame(context, {} as CanvasImageSource, 1_080, 1_920, 0, [
      { s: 0, e: 1, t: "Outside", style: {
        ...style,
        placement: {
          x: 0.95,
          y: 0.95,
          clampToFrame: false,
          snapToSafeZone: false,
        },
      } },
    ], style, 1_080, 1_920);
    expect(result.captionPlacement?.outsideSafeZone).toBe(true);
    expect(result.captionPlacement?.centerX).toBe(1_026);
    expect(result.captionPlacement?.centerY).toBe(1_824);
  });
});
