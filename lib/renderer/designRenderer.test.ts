// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DESIGN, LAYOUTS, LOOKS, type DesignSettings } from "../captions/design";
import { maskFromConfidence, titleYFor } from "../segmentation/personSegmenter";
import { mixSounds, synthesize } from "../sound/effects";
import { clearCaptionLayoutCacheForTests, paintFrame, type RenderCaption, type RenderStyle } from "./canvasRenderer";
import { blocksFor, motionAt, spokenWordIndex } from "./designRenderer";
import { zoomAt } from "./frameEffects";

const style: RenderStyle = { lay: "over", fs: 0.06, fc: "white", sc: "black", sw: 0.1, bold: true, bar: 0.2, pill: false, fontFamily: "inter", fontSize: 0.06 };
const caption: RenderCaption = { cueId: "a", s: 0, e: 4, t: "Get 50% off today", keyWord: 1 };
const design = (over: Partial<DesignSettings> = {}): DesignSettings => ({ ...DEFAULT_DESIGN, ...over });

function context() {
  const ctx = {
    canvas: { width: 720, height: 1280 },
    fillRect: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(), measureText: vi.fn((text: string) => ({ width: text.length * 20 })),
    fillText: vi.fn(), strokeText: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), clip: vi.fn(),
    save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })), createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  };
  return ctx as unknown as CanvasRenderingContext2D & typeof ctx;
}
const drawnText = (ctx: ReturnType<typeof context>) => ctx.fillText.mock.calls.map((call) => call[0]).join("");
const paint = (ctx: ReturnType<typeof context>, settings: DesignSettings, time = 1, extra: Record<string, unknown> = {}) =>
  paintFrame(ctx, {} as CanvasImageSource, 720, 1280, time, [caption], style, 720, 1280, { design: settings, durationSec: 4, ...extra });

beforeEach(() => clearCaptionLayoutCacheForTests());

describe("design layouts", () => {
  it("splits two-level around the key word and keeps every word in order", () => {
    const blocks = blocksFor(design({ layout: "two-level" }), caption, 1);
    expect(blocks.map((b) => [b.text, b.role])).toEqual([["Get", "small"], ["50%", "big"], ["off today", "small"]]);
  });
  it("shows one spoken word at a time", () => {
    expect(spokenWordIndex(caption, 0)).toBe(0);
    expect(spokenWordIndex(caption, 3.9)).toBe(3);
    expect(blocksFor(design({ layout: "one-word" }), caption, 1.5).map((b) => b.text)).toEqual(["50%"]);
  });
  it("keeps the key word on its own line when stacked", () => {
    expect(blocksFor(design({ layout: "stacked-left" }), caption, 1).map((b) => b.text)).toEqual(["Get", "50%", "off today"]);
  });
  it.each(LAYOUTS.flatMap((layout) => LOOKS.map((look) => [layout, look] as const)))("draws %s with the %s look", (layout, look) => {
    const ctx = context();
    const result = paint(ctx, design({ layout, look, motion: "pop" }), 1.2);
    expect(drawnText(ctx)).toContain("5");
    expect(result.captionPlacement).not.toBeNull();
  });
  it("types letters in over time", () => {
    expect(motionAt("typewriter", 0, 4, 10).letters).toBe(1);
    expect(motionAt("pop", 0, 4, 10).alpha).toBeGreaterThan(0.4);
    expect(motionAt("typewriter", 2, 4, 10).letters).toBe(10);
    expect(motionAt("pop", 1, 4, 10).scale).toBeCloseTo(1);
    expect(motionAt("punch", 0, 4, 10, true).scale).toBe(1);
  });
});

describe("frame extras", () => {
  it("shows a badge only during its time and draws the progress bar", () => {
    const badges = [{ id: "b", text: "SALE", startMs: 2000, endMs: 3000, corner: "top-right" as const }];
    const early = context();
    paint(early, design({ badges }), 1);
    expect(drawnText(early)).not.toContain("SALE");
    const on = context();
    paint(on, design({ badges, progress: true }), 2.5);
    expect(drawnText(on)).toContain("SALE");
    expect(on.fillRect.mock.calls.some((call) => call[1] > 1200 && call[2] === 720 * (2.5 / 4))).toBe(true);
  });
  it("draws a title behind the person only when a person is there", () => {
    const behind = design({ behind: [{ cueId: "a", text: "COLLAGEN", y: 0.1 }] });
    const nobody = context();
    paint(nobody, behind, 1, { person: () => ({ mask: {} as CanvasImageSource, coverage: 0.01, headTop: 1 }) });
    expect(drawnText(nobody)).not.toContain("COLLAGEN");
    const loading = context();
    paint(loading, behind, 1);
    expect(drawnText(loading)).not.toContain("COLLAGEN");
  });
  it("zooms in and back out within a key line", () => {
    const moments = [{ s: 1, e: 3 }];
    expect(zoomAt(moments, 0.5)).toBe(1);
    expect(zoomAt(moments, 2)).toBeCloseTo(1.12);
    expect(zoomAt(moments, 2.99)).toBeLessThan(1.02);
  });
  it("measures the person and places the title above the head", () => {
    const values = new Float32Array(100 * 100);
    for (let y = 40; y < 100; y += 1) for (let x = 30; x < 70; x += 1) values[y * 100 + x] = 1;
    const found = maskFromConfidence(values, 100, 100);
    expect(found.headTop).toBeCloseTo(0.4);
    expect(found.coverage).toBeCloseTo(0.24);
    expect(titleYFor(0.4)).toBeCloseTo(0.385);
    expect(titleYFor(1)).toBe(0.45);
  });
  it("mixes sounds at their time, the same every run, without clipping", () => {
    expect(synthesize("swoosh", 8000)).toEqual(synthesize("swoosh", 8000));
    const channel = new Float32Array(8000);
    mixSounds([channel], 8000, 0, [{ at: 0.5, kind: "pop" }]);
    expect(channel.slice(0, 3999).every((v) => v === 0)).toBe(true);
    expect(channel.slice(4000, 4700).some((v) => v !== 0)).toBe(true);
    expect(channel.every((v) => Math.abs(v) <= 1)).toBe(true);
  });
});
