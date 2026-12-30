import { expect, test } from "vitest";
import { isDark } from "./projectThumbnails";

const picture = (value: (point: number) => number) => Uint8ClampedArray.from({ length: 4 * 37 * 200 }, (_, i) => value(Math.floor(i / 4 / 37)));

test("a fade to black is dark; a dim room or a small bright subject is not", () => {
  expect(isDark(picture(() => 20))).toBe(true);
  expect(isDark(picture((point) => (point < 20 ? 200 : 10)))).toBe(false);
  expect(isDark(picture(() => 90))).toBe(false);
});
