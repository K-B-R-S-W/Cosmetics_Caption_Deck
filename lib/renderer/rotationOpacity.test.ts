import { describe, expect, it, vi } from "vitest";

import { DEFAULT_GLOBAL_STYLE } from "@/lib/captions";
import {
  clampCaptionOpacity,
  clampCaptionRotation,
  clearCaptionLayoutCacheForTests,
  paintFrame,
  type RenderCaption,
  type RenderStyle,
} from "./canvasRenderer";

function recorder() {
  const log: Array<[string, ...number[]]> = [];
  const alphas: number[] = [];
  let alpha = 1;
  const context = {
    font: "", textAlign: "left", textBaseline: "middle", lineJoin: "round", lineWidth: 0,
    strokeStyle: "", fillStyle: "", shadowColor: "", shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, filter: "none",
    fillRect: vi.fn(), drawImage: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: Array.from(text).length * 10 })),
    fillText: vi.fn(() => { alphas.push(alpha); }), strokeText: vi.fn(),
    beginPath: vi.fn(), rect: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), clip: vi.fn(),
    save: vi.fn(), restore: vi.fn(),
    translate: vi.fn((x: number, y: number) => { log.push(["translate", x, y]); }),
    scale: vi.fn(), rotate: vi.fn((rad: number) => { log.push(["rotate", rad]); }),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  } as unknown as CanvasRenderingContext2D;
  Object.defineProperty(context, "globalAlpha", { get: () => alpha, set: (value: number) => { alpha = value; } });
  return { context, log, alphas };
}

const base: RenderStyle = { ...DEFAULT_GLOBAL_STYLE, fontSize: 0.055, maxLineWidth: 0.9 };
const caption = (style: RenderStyle): RenderCaption => ({
  cueId: "c", s: 0, e: 3, t: "Hello there", style,
  words: [{ text: "Hello", start: 0, end: 1 }, { text: "there", start: 1, end: 2 }],
});
function paint(style: RenderStyle) {
  clearCaptionLayoutCacheForTests();
  const r = recorder();
  paintFrame(r.context, {} as CanvasImageSource, 1_000, 1_000, 1, [caption(style)], style, 1_000, 1_000);
  return r;
}

describe("caption rotation and opacity", () => {
  it("draws exactly as before when both are absent or at their defaults", () => {
    const plain = paint(base);
    const explicit = paint({ ...base, rotationDeg: 0, opacity: 1 });
    expect(explicit.log).toEqual(plain.log);
    expect(explicit.alphas).toEqual(plain.alphas);
    expect(plain.log.some(([name]) => name === "rotate")).toBe(false);
  });

  it("tilts the whole block about its centre by the chosen angle", () => {
    const { log } = paint({ ...base, rotationDeg: 10 });
    const rotateIndex = log.findIndex(([name]) => name === "rotate");
    expect(rotateIndex).toBeGreaterThan(0);
    expect(log[rotateIndex][1]).toBeCloseTo((10 * Math.PI) / 180, 10);
    const [, cx, cy] = log[rotateIndex - 1];
    // Rotating around a point is translate(point), rotate, translate(-point): the undo must mirror it.
    const undo = log[rotateIndex + 1];
    expect(undo[0]).toBe("translate");
    expect(undo[1]).toBeCloseTo(-cx, 6);
    expect(undo[2]).toBeCloseTo(-cy, 6);
  });

  it("makes the whole caption see-through by the chosen amount", () => {
    const { alphas } = paint({ ...base, opacity: 0.4 });
    expect(alphas.length).toBeGreaterThan(0);
    for (const alpha of alphas) expect(alpha).toBeCloseTo(0.4, 6);
  });

  it("keeps stored values safe: out-of-range or invalid values are clamped", () => {
    expect(clampCaptionRotation(500)).toBe(180);
    expect(clampCaptionRotation(-500)).toBe(-180);
    expect(clampCaptionRotation(Number.NaN)).toBe(0);
    expect(clampCaptionRotation(undefined)).toBe(0);
    expect(clampCaptionOpacity(0)).toBe(0.1);
    expect(clampCaptionOpacity(5)).toBe(1);
    expect(clampCaptionOpacity(Number.NaN)).toBe(1);
    expect(clampCaptionOpacity(undefined)).toBe(1);
  });
});
