import { expect, test } from "vitest";
import { agree, calmAround, changed, lightness, missedBetween, settleAreas, type Say } from "./steadyCutouts";

const GREY = [120, 120, 120, 255];
const SKIN = [220, 170, 140, 255];
/** Two points: the mask and the colour at each. */
const frame = (mask: [number, number] | null, a = GREY, b = GREY): Say => ({ mask: mask && Uint8Array.from(mask), colors: Uint8ClampedArray.from([...a, ...b]) });
const at = Int32Array.from([0, 4]);
const alphas = (frames: Say[], own: number) => [...agree(frames, own, at)].filter((_, i) => i % 4 === 3);

test("a mask that jumps for one frame where nothing moved is put right", () => {
  const calm = frame([255, 0]);
  expect(alphas([calm, calm, frame([0, 255]), calm, calm], 2)).toEqual([255, 0]);
  // Also when nobody was found at all in that frame.
  expect(alphas([calm, calm, frame(null), calm, calm], 2)).toEqual([255, 0]);
});

test("a hand passing for one frame keeps its own shape", () => {
  const wall = frame([0, 0]);
  expect(alphas([wall, wall, frame([255, 0], SKIN), wall, wall], 2)).toEqual([255, 0]);
});

test("where the frames agree the soft edge is kept as it is", () => {
  expect(alphas([frame([100, 0]), frame([110, 0]), frame([105, 4])], 1)).toEqual([110, 0]);
});

test("someone lost in a flash is taken from the frames around it, but not across a cut away from them", () => {
  expect(missedBetween([0.3, 0.3, 0.02, 0, 0.05, 0.28], 3, 0.08)).toEqual([1, 5]);
  expect(missedBetween([0.3, 0.3, 0, 0, 0], 2, 0.08)).toBeNull();
  expect(missedBetween([0.3, 0.29, 0.3], 1, 0.08)).toBeNull();
});

test("a flash changes most of the picture; someone moving does not", () => {
  const picture = (value: (point: number) => number) => Uint8ClampedArray.from({ length: 4 * 97 * 100 }, (_, i) => value(Math.floor(i / 4 / 97)));
  const calm = picture(() => 90);
  expect(changed(calm, picture(() => 250))).toBe(true);
  expect(changed(calm, picture((point) => point < 30 ? 250 : 90))).toBe(false);
});

test("a frame in a flash is known by being lighter than frames on both sides", () => {
  expect(lightness(Uint8ClampedArray.from([30, 60, 90, 255]))).toBe(60);
  expect(calmAround([80, 90, 140, 200, 120, 85, 100], 3)).toEqual([0, 5]);
  // Getting lighter for good: another shot.
  expect(calmAround([80, 90, 200, 200, 205], 2)).toBeNull();
});

test("a second person who comes and goes stays as decided until nearly every frame says otherwise", () => {
  const on = new Uint8Array(100).fill(255);
  const off = new Uint8Array(100);
  const settled = (masks: (Uint8Array | null)[], own: Uint8Array, last?: Uint8ClampedArray) => {
    const alpha = new Uint8ClampedArray(400);
    own.forEach((value, i) => { alpha[i * 4 + 3] = value; });
    settleAreas(alpha, masks, 10, 10, last);
    return alpha[3];
  };
  const seen = new Uint8ClampedArray(400).fill(255);
  const unseen = new Uint8ClampedArray(400);
  expect(settled([on, on, off, on, on], off)).toBe(255);
  expect(settled([on, off, null, on, off], off, seen)).toBe(255);
  expect(settled([on, off, on, on, off], on, unseen)).toBe(0);
  expect(settled([on, on, off, on, on], off, unseen)).toBe(255);
  // Someone who walks in passes each point once, and is left as found.
  expect(settled([off, off, off, on, on], on, unseen)).toBe(255);
});
