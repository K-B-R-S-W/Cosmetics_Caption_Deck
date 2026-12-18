import { describe, expect, it } from "vitest";
import { filmstripTimes, visibleFrameRange } from "./filmstrip";

describe("filmstrip", () => {
  it("samples the middle of equal slices", () => {
    expect(filmstripTimes(4000, 4)).toEqual([500, 1500, 2500, 3500]);
  });
  it("returns nothing for an unusable duration or count", () => {
    expect(filmstripTimes(0, 5)).toEqual([]);
    expect(filmstripTimes(Number.NaN, 5)).toEqual([]);
    expect(filmstripTimes(1000, 0)).toEqual([]);
  });
  it("keeps every sample inside the video", () => {
    const times = filmstripTimes(240_000, 40);
    expect(times).toHaveLength(40);
    expect(Math.min(...times)).toBeGreaterThan(0);
    expect(Math.max(...times)).toBeLessThan(240_000);
  });
  it("finds the pictures that are on screen, with one spare each side", () => {
    // 40 pictures over 40 s at 0.1 px/ms = 4000 px wide. Viewing 1000-2000 px = 10 s to 20 s = pictures 10..19.
    expect(visibleFrameRange(40, 40_000, 1000, 1000, 0.1)).toEqual({ start: 9, end: 21 });
  });
  it("clamps at both ends and handles a missing strip", () => {
    expect(visibleFrameRange(40, 40_000, 0, 100_000, 0.1)).toEqual({ start: 0, end: 40 });
    expect(visibleFrameRange(0, 40_000, 0, 100, 0.1)).toEqual({ start: 0, end: 0 });
  });
});
