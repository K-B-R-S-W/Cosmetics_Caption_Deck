import { describe, expect, it } from "vitest";
import { coverGain, coverMask, missesPresenter, otherPerson, presenterMask, presenterSeed, sealGaps } from "./presenterFinder";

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

describe("the clothes of someone in an added picture", () => {
  const skin: Box = [20, 0, 14, 30];
  const dressed: Box = [14, 0, 26, 38];
  const people = fill(255, presenter, skin);
  const own = fill(255, presenter);
  const onTowel = { x: 16 / W, y: 20 / H };
  it("tries points beside the skin, never on the presenter", () => {
    const other = otherPerson(people, own, W, H)!;
    expect(other.box).toEqual({ left: 20, right: 33, top: 0, bottom: 29 });
    expect(other.pixels).toHaveLength(14 * 30);
    expect(other.tries.some((point) => point.x * W < 20)).toBe(true);
    expect(other.tries.some((point) => point.x * W >= 34)).toBe(true);
    expect(otherPerson(own, own, W, H)).toBeNull();
    expect(otherPerson(fill(255, presenter, [0, 80, 15, 18]), own, W, H)).toBeNull();
  });
  it("keeps a point that holds the whole person and more, not the wall or the room", () => {
    const other = otherPerson(people, own, W, H)!;
    expect(coverGain(fill(1, dressed), other, own, W, H, onTowel)).toBeGreaterThan(0);
    expect(coverGain(fill(1, [0, 0, 18, 100]), other, own, W, H, onTowel)).toBe(0);
    expect(coverGain(fill(1, [0, 0, W, 40]), other, own, W, H, onTowel)).toBe(0);
  });
  it("closes thin gaps and small holes, not open space", () => {
    // Two parts with a gap of one, and a hole of 2 by 2 in the first.
    const alpha = new Uint8ClampedArray(W * H * 4);
    fill(1, [5, 5, 12, 20], [18, 5, 12, 20]).forEach((on, i) => { alpha[i * 4 + 3] = on ? 255 : 0; });
    const at = (x: number, y: number) => (y * W + x) * 4 + 3;
    for (const [x, y] of [[9, 10], [10, 10], [9, 11], [10, 11]]) alpha[at(x, y)] = 0;
    sealGaps(alpha, own, W, H);
    expect([alpha[at(17, 12)], alpha[at(9, 10)], alpha[at(10, 11)]]).toEqual([255, 255, 255]);
    expect([alpha[at(3, 12)], alpha[at(32, 12)], alpha[at(12, 27)]]).toEqual([0, 0, 0]);
  });
  it("prefers the clothes over the wall beside them, though the wall is bigger", () => {
    const other = otherPerson(people, own, W, H)!;
    const wall = coverGain(fill(1, skin, [34, 0, 26, 30]), other, own, W, H, { x: 40 / W, y: 0.1 });
    expect(coverGain(fill(1, dressed), other, own, W, H, onTowel)).toBeGreaterThan(wall);
  });
  it("cuts out the clothes, and nothing once the picture has gone", () => {
    const colour = (value: number) => new Uint8ClampedArray(W * H * 4).fill(value);
    const known = { ...onTowel, size: (26 * 38) / (W * H), color: [200, 200, 200] as const };
    const cut = (cover: Parameters<typeof coverMask>[5], shown: number, persons = own, area = dressed) => coverMask(fill(1, area), persons, colour(shown), W, H, cover);
    expect(cut(onTowel, 0, people)!.alpha[(20 * W + 16) * 4 + 3]).toBe(255);
    expect(cut(onTowel, 0)).toBeNull();
    // The person model may lose them for a moment: what was there before is still there.
    expect(cut(known, 210)).not.toBeNull();
    expect(cut(known, 60)).toBeNull();
    expect(cut(known, 200, own, [0, 0, W, 60])).toBeNull();
    // Something pointed at by hand need not be a person.
    expect(cut({ ...onTowel, hand: true }, 0)).not.toBeNull();
    expect(cut({ ...known, hand: true }, 60)).toBeNull();
  });
});

describe("where the two models disagree about the presenter", () => {
  it("leaves out the room when the cut-out ran over into it", () => {
    const people = fill(255, presenter, legs);
    const spilled = presenterMask(fill(1, presenter, legs, [0, 30, 15, 45]), people, W, H)!;
    expect(spilled.leaked).toBe(true);
    expect(spilled.alpha[(50 * W + 5) * 4 + 3]).toBe(0);
    // A bottle they hold up is kept.
    const holding = presenterMask(fill(1, presenter, legs, [45, 50, 8, 20]), people, W, H)!;
    expect(holding.leaked).toBe(false);
    expect(holding.alpha[(60 * W + 48) * 4 + 3]).toBe(255);
  });
  it("counts a gap inside them or something big they hold, not a strip of chair", () => {
    const own = fill(255, presenter);
    const people = (...holes: Box[]) => { const out = fill(255, presenter); fill(1, ...holes).forEach((on, i) => { if (on) out[i] = 0; }); return out; };
    expect(missesPresenter(own, people([25, 55, 6, 6]), W, H)).toBe(true);
    expect(missesPresenter(own, people([15, 40, 4, 40]), W, H)).toBe(false);
    expect(missesPresenter(own, people([15, 40, 10, 40]), W, H)).toBe(true);
    expect(missesPresenter(own, own, W, H)).toBe(false);
  });
});
