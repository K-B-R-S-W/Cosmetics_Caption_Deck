export const DEFAULT_WORD_TIMING = Object.freeze({ offsetMs: 0, speed: 1 });

export const WORD_TIMING_LIMITS = Object.freeze({
  minimumOffsetMs: -500,
  maximumOffsetMs: 500,
  minimumSpeed: 0.8,
  maximumSpeed: 1.25,
  offsetStepMs: 10,
  speedStep: 0.01,
});

export type CaptionWordTiming = Readonly<{
  offsetMs: number;
  speed: number;
}>;

export type WordTime = Readonly<{ startMs: number; endMs: number }>;

export type MappedWordTimes = Readonly<{
  words: readonly WordTime[];
  collapsedAtStart: number;
  collapsedAtEnd: number;
}>;

export function normalizeWordTiming(value: CaptionWordTiming): CaptionWordTiming {
  return {
    offsetMs: Math.round(value.offsetMs),
    speed: Math.round(value.speed * 100) / 100,
  };
}

export function isValidWordTiming(value: CaptionWordTiming): boolean {
  return Number.isFinite(value.offsetMs) &&
    Number.isInteger(value.offsetMs) &&
    value.offsetMs >= WORD_TIMING_LIMITS.minimumOffsetMs &&
    value.offsetMs <= WORD_TIMING_LIMITS.maximumOffsetMs &&
    Number.isFinite(value.speed) &&
    value.speed >= WORD_TIMING_LIMITS.minimumSpeed &&
    value.speed <= WORD_TIMING_LIMITS.maximumSpeed &&
    value.speed === Math.round(value.speed * 100) / 100;
}

export function mapWordTimes(
  words: readonly WordTime[],
  cueStartMs: number,
  cueEndMs: number,
  timing: CaptionWordTiming,
): MappedWordTimes {
  if (timing.offsetMs === 0 && timing.speed === 1) {
    return {
      words: words.map((word) => ({ startMs: word.startMs, endMs: word.endMs })),
      collapsedAtStart: words.filter((word) =>
        word.startMs === cueStartMs && word.endMs === cueStartMs
      ).length,
      collapsedAtEnd: words.filter((word) =>
        word.startMs === cueEndMs && word.endMs === cueEndMs
      ).length,
    };
  }

  const clamp = (timeMs: number) => Math.max(cueStartMs, Math.min(cueEndMs, timeMs));
  let previousStart = cueStartMs;
  let collapsedAtStart = 0;
  let collapsedAtEnd = 0;
  const mapped = words.map((word) => {
    const map = (timeMs: number) => clamp(Math.round(
      cueStartMs + (timeMs - cueStartMs) / timing.speed + timing.offsetMs,
    ));
    const startMs = Math.max(previousStart, map(word.startMs));
    const endMs = Math.max(startMs, map(word.endMs));
    previousStart = startMs;
    if (startMs === cueStartMs && endMs === cueStartMs) collapsedAtStart += 1;
    if (startMs === cueEndMs && endMs === cueEndMs) collapsedAtEnd += 1;
    return { startMs, endMs };
  });
  return { words: mapped, collapsedAtStart, collapsedAtEnd };
}
