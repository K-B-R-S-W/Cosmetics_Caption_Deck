import { describe, expect, it } from "vitest";
import { presenterMask, presenterSeed } from "./presenterFinder";

const W = 60; const H = 100;
type Box = readonly [x: number, y: number, w: number, h: number];
const fill = (value: number, ...boxes: Box[]) => {
  const out = new Float32Array(W * H);
  for (const [x, y, w, h] of boxes) for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w; i += 1) out[j * W + i] = value;
  return out;
};
const alphaAt = (found: NonNullable<ReturnType<typeof presenterMask>>, x: number, y: number) => found.alpha[(y * W + x) * 4 + 3];
const presenter: Box = [15, 40, 30, 40];
const legs: Box = [15, 80, 30, 20];
const woman: Box = [10, 0, 25, 40];

describe("the presenter apart from people in added pictures", () => {
  it("leaves the woman above out, though the two touch", () => {
    const found = presenterMask(fill(1, presenter), fill(255, presenter, legs, woman), W, H)!;
    expect(alphaAt(found, 20, 20)).toBe(0);
    expect(alphaAt(found, 30, 60)).toBe(255);
    expect(found.headTop).toBeCloseTo(0.4);
  });
  it("fills in legs the point model missed", () => {
    const found = presenterMask(fill(1, presenter), fill(255, presenter, legs), W, H)!;
    expect(alphaAt(found, 30, 90)).toBe(255);
  });
  it("leaves out someone beside them, and specks in the picture above", () => {
    const beside: Box = [48, 50, 12, 45];
    const speck: Box = [20, 5, 4, 4];
    const found = presenterMask(fill(1, presenter, speck), fill(255, presenter, beside, speck), W, H)!;
    expect(alphaAt(found, 52, 60)).toBe(0);
    expect(alphaAt(found, 21, 6)).toBe(0);
  });
  it("finds nobody when hardly anything is picked", () => {
    expect(presenterMask(fill(1, [10, 50, 4, 4]), fill(255, presenter), W, H)).toBeNull();
  });
  it("starts from the presenter's body, or the point given", () => {
    const people = fill(255, presenter, woman);
    const seed = presenterSeed(people, W, H)!;
    expect(seed.x).toBeCloseTo(0.5);
    expect(seed.y).toBeGreaterThan(0.44);
    expect(presenterSeed(people, W, H, { x: 0.3, y: 0.1 })).toEqual({ x: 0.3, y: 0.1 });
    // They moved a little: the nearest part of them is used.
    expect(presenterSeed(people, W, H, { x: 0.8, y: 0.6 })!.x).toBeLessThan(0.76);
    expect(presenterSeed(fill(255), W, H)).toBeNull();
  });
});
