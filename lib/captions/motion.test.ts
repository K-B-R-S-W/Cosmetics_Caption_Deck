import { describe, expect, it } from "vitest";
import {
  DEFAULT_EXIT, DEFAULT_LOOP, EXIT_EFFECTS, LOOP_EFFECTS, NO_MOTION, effectiveExitDurationMs, getCaptionMotion, resolveExit, resolveLoop,
} from "./motion";

const base = { cueStartMs: 1000, cueEndMs: 5000, exit: DEFAULT_EXIT, loop: DEFAULT_LOOP };

describe("exit animation", () => {
  it("leaves the caption alone until the exit window starts", () => {
    for (const effect of EXIT_EFFECTS) {
      expect(getCaptionMotion({ ...base, exit: { effect, durationMs: 400 }, currentTimeMs: 3000 })).toEqual(NO_MOTION);
    }
  });
  it("fades out completely at the end", () => {
    const end = getCaptionMotion({ ...base, exit: { effect: "fade", durationMs: 400 }, currentTimeMs: 5000 });
    expect(end.opacity).toBeCloseTo(0, 6);
    const mid = getCaptionMotion({ ...base, exit: { effect: "fade", durationMs: 400 }, currentTimeMs: 4800 });
    expect(mid.opacity).toBeGreaterThan(0);
    expect(mid.opacity).toBeLessThan(1);
  });
  it("each effect moves, shrinks, blurs or falls on the way out", () => {
    const at = (effect: typeof EXIT_EFFECTS[number]) => getCaptionMotion({ ...base, exit: { effect, durationMs: 400 }, currentTimeMs: 4900 });
    expect(at("slide-down").yEm).toBeGreaterThan(0);
    expect(at("zoom-out").scale).toBeLessThan(1);
    expect(at("blur-out").blurEm).toBeGreaterThan(0);
    expect(at("drop").yEm).toBeGreaterThan(0);
  });
  it("never takes more than a third of a short caption", () => {
    expect(effectiveExitDurationMs(600, { effect: "fade", durationMs: 1500 })).toBeCloseTo(210, 6);
    expect(effectiveExitDurationMs(10_000, { effect: "fade", durationMs: 400 })).toBe(400);
    expect(effectiveExitDurationMs(10_000, { effect: "none", durationMs: 400 })).toBe(0);
  });
});

describe("loop animation", () => {
  it("starts at no offset so nothing jumps when a caption appears", () => {
    for (const effect of LOOP_EFFECTS) {
      const m = getCaptionMotion({ ...base, loop: { effect, speed: 1, intensity: 1 }, currentTimeMs: 1000 });
      expect(m.yEm).toBeCloseTo(0, 9);
      expect(m.xEm).toBeCloseTo(0, 9);
      expect(m.rotationRad).toBeCloseTo(0, 9);
      expect(m.scale).toBeCloseTo(1, 9);
    }
  });
  it("repeats every period and goes faster with speed", () => {
    const loop = { effect: "float" as const, speed: 1, intensity: 1 };
    const a = getCaptionMotion({ ...base, loop, currentTimeMs: 1000 + 600 });
    const b = getCaptionMotion({ ...base, loop, currentTimeMs: 1000 + 600 + 2400 });
    expect(a.yEm).toBeCloseTo(b.yEm, 9);
    const fast = getCaptionMotion({ ...base, loop: { ...loop, speed: 2 }, currentTimeMs: 1000 + 300 });
    expect(fast.yEm).toBeCloseTo(a.yEm, 9);
  });
  it("stays small even at full intensity (no flashing, no large swings)", () => {
    for (const effect of LOOP_EFFECTS) {
      for (let t = 1000; t < 5000; t += 37) {
        const m = getCaptionMotion({ ...base, loop: { effect, speed: 2, intensity: 1 }, currentTimeMs: t });
        expect(Math.abs(m.yEm)).toBeLessThanOrEqual(0.12 + 1e-9);
        expect(Math.abs(m.xEm)).toBeLessThanOrEqual(0.05 + 1e-9);
        expect(Math.abs(m.rotationRad)).toBeLessThanOrEqual((3 * Math.PI) / 180 + 1e-9);
        expect(Math.abs(m.scale - 1)).toBeLessThanOrEqual(0.05 + 1e-9);
        expect(m.opacity).toBe(1);
      }
    }
  });
  it("does nothing with reduced motion", () => {
    expect(getCaptionMotion({
      ...base, loop: { effect: "sway", speed: 1, intensity: 1 }, exit: { effect: "drop", durationMs: 400 }, currentTimeMs: 4900, reducedMotion: true,
    })).toEqual(NO_MOTION);
  });
  it("combines with the exit", () => {
    const m = getCaptionMotion({ ...base, loop: { effect: "pulse", speed: 1, intensity: 1 }, exit: { effect: "zoom-out", durationMs: 400 }, currentTimeMs: 4900 });
    expect(m.scale).toBeLessThan(1.05);
    expect(m.opacity).toBeLessThan(1);
  });
});

describe("stored settings", () => {
  it("fall back and clamp instead of failing", () => {
    expect(resolveExit(undefined)).toEqual(DEFAULT_EXIT);
    expect(resolveExit({ effect: "bogus", durationMs: "x" })).toEqual(DEFAULT_EXIT);
    expect(resolveExit({ effect: "fade", durationMs: 99_999 })).toEqual({ effect: "fade", durationMs: 1500 });
    expect(resolveLoop({ effect: "sway", speed: -4, intensity: Number.NaN })).toEqual({ effect: "sway", speed: 0.5, intensity: 0.6 });
    expect(resolveLoop({})).toEqual(DEFAULT_LOOP);
  });
});
