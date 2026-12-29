import { expect, test } from "vitest";
import { agree, changed, missedBetween, type Say } from "./steadyCutouts";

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
