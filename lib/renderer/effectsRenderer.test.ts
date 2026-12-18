import { describe, expect, it, vi } from "vitest";

import { DEFAULT_GLOBAL_STYLE } from "@/lib/captions";
import { gradeFromLook, NEUTRAL_GRADE } from "@/lib/captions/grade";
import { clearCaptionLayoutCacheForTests, paintFrame, resetCanvasFilterSupportForTests, type PaintFrameOptions, type RenderCaption, type RenderStyle } from "./canvasRenderer";

function recorder() {
  const calls: string[] = [];
  const alphas: number[] = [];
  const filters: string[] = [];
  let alpha = 1;
  let filter = "none";
  const ctx = {
    font: "", textAlign: "left", textBaseline: "middle", lineJoin: "round", lineWidth: 0, strokeStyle: "", fillStyle: "",
    shadowColor: "", shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, globalCompositeOperation: "source-over",
    fillRect: vi.fn((..._a: number[]) => { calls.push("fillRect"); }),
    clearRect: vi.fn(() => { calls.push("clearRect"); }),
    drawImage: vi.fn(() => { calls.push("drawImage"); }),
    measureText: vi.fn((t: string) => ({ width: Array.from(t).length * 10 })),
    fillText: vi.fn(() => { alphas.push(alpha); }), strokeText: vi.fn(),
    beginPath: vi.fn(), rect: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), clip: vi.fn(), save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  } as unknown as CanvasRenderingContext2D;
  Object.defineProperty(ctx, "globalAlpha", { get: () => alpha, set: (v: number) => { alpha = v; } });
  Object.defineProperty(ctx, "filter", { get: () => filter, set: (v: string) => { filter = v; filters.push(v); } });
  return { ctx, calls, alphas, filters };
}

const style: RenderStyle = { ...DEFAULT_GLOBAL_STYLE, fontSize: 0.055, maxLineWidth: 0.9 };
const caption: RenderCaption = {
  cueId: "c", s: 0, e: 4, t: "Hello there", style,
  words: [{ text: "Hello", start: 0, end: 1 }, { text: "there", start: 1, end: 2 }],
};
function paint(timeSec: number, options?: PaintFrameOptions) {
  clearCaptionLayoutCacheForTests();
  resetCanvasFilterSupportForTests();
  const r = recorder();
  paintFrame(r.ctx, {} as CanvasImageSource, 1_000, 1_000, timeSec, [caption], style, 1_000, 1_000, options);
  return r;
}

describe("colour grade in the renderer", () => {
  it("draws the video exactly as before with no grade or a neutral one", () => {
    const plain = paint(2);
    const neutral = paint(2, { grade: NEUTRAL_GRADE });
    expect(neutral.calls).toEqual(plain.calls);
    expect(neutral.filters).toEqual(plain.filters);
  });
  it("applies the filter to the video only and clears it before the captions", () => {
    const { filters, calls } = paint(2, { grade: { ...NEUTRAL_GRADE, contrast: 0.4, saturation: 0.5 } });
    const at = filters.indexOf("contrast(1.200) saturate(1.500)");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(filters[at + 1]).toBe("none");
    expect(calls).toContain("drawImage");
  });
  it("adds a vignette and a warmth wash when asked", () => {
    const { ctx } = (() => { const r = paint(2, { grade: { ...gradeFromLook("cinematic"), warmth: 0.5 } }); return r; })();
    expect(ctx.createRadialGradient).toHaveBeenCalledTimes(1);
  });
});

describe("backdrop for key colour and transparent export", () => {
  it("fills the key colour and draws no video", () => {
    const { ctx, calls } = paint(2, { backdrop: { kind: "key", color: "#00B140" }, grade: gradeFromLook("vivid") });
    expect(calls).not.toContain("drawImage");
    expect(ctx.fillRect).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalled();
  });
  it("clears to transparent and draws no video, with the captions still drawn", () => {
    const { ctx, calls } = paint(2, { backdrop: { kind: "transparent" } });
    expect(calls[0]).toBe("clearRect");
    expect(calls).not.toContain("drawImage");
    expect(ctx.fillText).toHaveBeenCalled();
  });
});

describe("exit and loop in the renderer", () => {
  it("fades the caption out at the end", () => {
    const motion = { exit: { effect: "fade" as const, durationMs: 400 }, loop: { effect: "none" as const, speed: 1, intensity: 0.6 } };
    const early = paint(2, { motion });
    const late = paint(3.9, { motion });
    expect(early.alphas.every((a) => Math.abs(a - 1) < 1e-9)).toBe(true);
    expect(Math.max(...late.alphas)).toBeLessThan(0.5);
  });
  it("moves the caption with a loop, and not with reduced motion", () => {
    const motion = { exit: { effect: "none" as const, durationMs: 400 }, loop: { effect: "sway" as const, speed: 1, intensity: 1 } };
    const moving = paint(0.6, { motion });
    expect(vi.mocked(moving.ctx.rotate).mock.calls.length).toBe(1);
    const still = paint(0.6, { motion, reducedMotion: true });
    expect(vi.mocked(still.ctx.rotate).mock.calls.length).toBe(0);
  });
  it("is identical to before with no motion set", () => {
    const a = paint(2);
    const b = paint(2, { motion: { exit: { effect: "none", durationMs: 400 }, loop: { effect: "none", speed: 1, intensity: 0.6 } } });
    expect(b.alphas).toEqual(a.alphas);
    expect(vi.mocked(b.ctx.translate).mock.calls).toEqual(vi.mocked(a.ctx.translate).mock.calls);
  });
});

describe("caption layers in the renderer", () => {
  const top: RenderCaption = { ...caption, cueId: "t", t: "Title", layer: 1 };
  const base: RenderCaption = { ...caption, layer: 0 };
  function paintLayers(captions: RenderCaption[], options?: PaintFrameOptions) {
    clearCaptionLayoutCacheForTests();
    resetCanvasFilterSupportForTests();
    const r = recorder();
    paintFrame(r.ctx, {} as CanvasImageSource, 1_000, 1_000, 2, captions, style, 1_000, 1_000, options);
    return r;
  }
  it("shows the current caption of every layer at the same moment", () => {
    const both = paintLayers([base, top]);
    const one = paintLayers([base]);
    expect(both.alphas.length).toBeGreaterThan(one.alphas.length);
  });
  it("draws the picture once, not once per layer", () => {
    const both = paintLayers([base, top]);
    expect(both.calls.filter((c) => c === "drawImage")).toHaveLength(1);
    expect(both.calls.filter((c) => c === "fillRect").length).toBe(paintLayers([base]).calls.filter((c) => c === "fillRect").length);
  });
  it("clears a transparent frame once, so later layers do not erase earlier ones", () => {
    const both = paintLayers([base, top], { backdrop: { kind: "transparent" } });
    expect(both.calls.filter((c) => c === "clearRect")).toHaveLength(1);
  });
  it("a project with no layers is drawn exactly as before", () => {
    const plain = paintLayers([{ ...caption }]);
    const same = paint(2);
    expect(plain.calls).toEqual(same.calls);
  });
});
