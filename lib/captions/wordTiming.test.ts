import { describe, expect, it } from "vitest";

import {
  DEFAULT_WORD_TIMING,
  isValidWordTiming,
  mapWordTimes,
  normalizeWordTiming,
} from "./wordTiming";

const words = [
  { startMs: 1_000, endMs: 1_400 },
  { startMs: 1_400, endMs: 1_800 },
  { startMs: 1_800, endMs: 2_000 },
];

describe("mapWordTimes", () => {
  it("is an exact, immutable identity at offset 0 and speed 1", () => {
    const result = mapWordTimes(words, 1_000, 2_000, DEFAULT_WORD_TIMING);
    expect(result.words).toEqual(words);
    expect(result.words).not.toBe(words);
    expect(words).toEqual([
      { startMs: 1_000, endMs: 1_400 },
      { startMs: 1_400, endMs: 1_800 },
      { startMs: 1_800, endMs: 2_000 },
    ]);
  });

  it.each([
    ["positive offset", { offsetMs: 100, speed: 1 }, [[1_100, 1_500], [1_500, 1_900], [1_900, 2_000]]],
    ["negative offset", { offsetMs: -200, speed: 1 }, [[1_000, 1_200], [1_200, 1_600], [1_600, 1_800]]],
    ["slower", { offsetMs: 0, speed: 0.8 }, [[1_000, 1_500], [1_500, 2_000], [2_000, 2_000]]],
    ["faster", { offsetMs: 0, speed: 1.25 }, [[1_000, 1_320], [1_320, 1_640], [1_640, 1_800]]],
    ["offset and speed", { offsetMs: 100, speed: 0.8 }, [[1_100, 1_600], [1_600, 2_000], [2_000, 2_000]]],
  ] as const)("maps %s", (_label, timing, expected) => {
    expect(mapWordTimes(words, 1_000, 2_000, timing).words.map((word) => [word.startMs, word.endMs]))
      .toEqual(expected);
  });

  it("clamps both ends, preserves monotonic starts, and counts collapsed words", () => {
    const source = [
      { startMs: 900, endMs: 950 },
      { startMs: 1_000, endMs: 1_000 },
      { startMs: 1_900, endMs: 2_000 },
      { startMs: 2_100, endMs: 2_200 },
    ];
    const result = mapWordTimes(source, 1_000, 2_000, { offsetMs: 0, speed: 0.8 });
    expect(result.words[0]).toEqual({ startMs: 1_000, endMs: 1_000 });
    expect(result.words.at(-1)).toEqual({ startMs: 2_000, endMs: 2_000 });
    expect(result.collapsedAtStart).toBe(2);
    expect(result.collapsedAtEnd).toBe(2);
    expect(result.words.every((word, index) => index === 0 ||
      word.startMs >= result.words[index - 1].startMs)).toBe(true);
  });

  it("handles a zero-length single word and rounds to milliseconds", () => {
    const result = mapWordTimes([{ startMs: 1_333.4, endMs: 1_333.4 }], 1_000, 2_000, {
      offsetMs: 11,
      speed: 1.11,
    });
    expect(result.words).toEqual([{ startMs: 1_311, endMs: 1_311 }]);
  });
});

describe("word timing validation", () => {
  it("normalizes offset to an integer and speed to two decimals", () => {
    expect(normalizeWordTiming({ offsetMs: 10.6, speed: 0.836 })).toEqual({ offsetMs: 11, speed: 0.84 });
  });

  it.each([
    [{ offsetMs: -500, speed: 0.8 }, true],
    [{ offsetMs: 500, speed: 1.25 }, true],
    [{ offsetMs: 1.5, speed: 1 }, false],
    [{ offsetMs: 501, speed: 1 }, false],
    [{ offsetMs: 0, speed: 0.799 }, false],
    [{ offsetMs: 0, speed: 1.251 }, false],
    [{ offsetMs: 0, speed: 0.833 }, false],
    [{ offsetMs: Number.NaN, speed: 1 }, false],
  ])("validates %o", (value, expected) => {
    expect(isValidWordTiming(value)).toBe(expected);
  });
});
