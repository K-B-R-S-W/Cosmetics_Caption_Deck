import {
  MINIMUM_CUE_DURATION_MS,
  type CaptionCue,
  type ProjectDocument,
  type TimedWord,
} from "./document";

export type AlignmentWordTime = Readonly<{
  id: string;
  start: number;
  end: number;
}>;

type AppliedWord = Readonly<{
  word: TimedWord;
  changed: boolean;
}>;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function applyWords(
  cue: CaptionCue,
  times: ReadonlyMap<string, AlignmentWordTime>,
  cueStartMs: number,
  cueEndMs: number,
): { words: TimedWord[]; changed: boolean } {
  let changed = false;
  let previousStart = cueStartMs;
  const words = cue.words.map((word): TimedWord => {
    const time = times.get(word.id);
    if (
      !time ||
      word.timingSource === "manual" ||
      word.timingSource === "aligned"
    ) {
      previousStart = Math.max(previousStart, word.startMs);
      return word;
    }
    const maximumStart = Math.max(cueStartMs, cueEndMs - 1);
    const minimumStart = Math.min(previousStart, maximumStart);
    const startMs = Math.round(clamp(time.start * 1_000, minimumStart, maximumStart));
    const endMs = Math.round(clamp(
      time.end * 1_000,
      Math.min(startMs + 1, cueEndMs),
      cueEndMs,
    ));
    if (endMs <= startMs) {
      previousStart = Math.max(previousStart, word.startMs);
      return word;
    }
    changed = true;
    previousStart = startMs;
    return {
      ...word,
      startMs,
      endMs,
      timingSource: "aligned" as const,
    };
  });
  return { words, changed };
}

function boundsFor(words: readonly TimedWord[]): { startMs: number; endMs: number } {
  return {
    startMs: Math.min(...words.map((word) => word.startMs)),
    endMs: Math.max(...words.map((word) => word.endMs)),
  };
}

/**
 * Apply validated alignment times by word id. Text is never compared or
 * changed; unknown, manual and already-aligned words are skipped. Cues that
 * receive at least one aligned word take their first-word start and last-word
 * end, clamped so cues never overlap and never fall below the minimum duration.
 */
export function applyAlignmentToDocument(
  document: ProjectDocument,
  times: readonly AlignmentWordTime[],
  videoDurationMs?: number,
): ProjectDocument {
  if (times.length === 0 || document.cues.length === 0) return document;
  const byId = new Map<string, AlignmentWordTime>();
  for (const time of times) {
    if (
      Number.isFinite(time.start) &&
      Number.isFinite(time.end) &&
      time.start >= 0 &&
      time.end >= time.start
    ) {
      byId.set(time.id, time);
    }
  }
  if (byId.size === 0) return document;

  const durationMs = Math.max(
    0,
    videoDurationMs ?? Math.max(...document.cues.map((cue) => cue.endMs)),
  );
  const order = document.cues
    .map((cue, index) => ({ cue, index }))
    .sort((left, right) => left.cue.startMs - right.cue.startMs || left.cue.endMs - right.cue.endMs);

  const updated = new Map<number, CaptionCue>();
  let previousEnd = 0;
  for (let position = 0; position < order.length; position += 1) {
    const { cue, index } = order[position];
    const next = order[position + 1]?.cue;
    const upperBound = Math.min(next ? next.startMs : durationMs, durationMs);
    const hasResult = cue.words.some((word) => {
      const time = byId.get(word.id);
      return Boolean(
        time &&
        word.timingSource !== "manual" &&
        word.timingSource !== "aligned",
      );
    });
    if (!hasResult) {
      previousEnd = Math.max(previousEnd, cue.endMs);
      continue;
    }

    const roughUpper = Math.max(
      durationMs,
      cue.endMs,
      ...Array.from(byId.values(), (time) => Math.round(time.end * 1_000) + 1),
    );
    const roughWords = applyWords(cue, byId, 0, roughUpper);
    if (!roughWords.changed) {
      previousEnd = Math.max(previousEnd, cue.endMs);
      continue;
    }
    const desired = boundsFor(roughWords.words);
    const availableStart = Math.max(0, previousEnd);
    const availableEnd = Math.max(availableStart, upperBound);
    if (availableEnd - availableStart < MINIMUM_CUE_DURATION_MS) {
      previousEnd = Math.max(previousEnd, cue.endMs);
      continue;
    }

    const startMs = Math.round(clamp(desired.startMs, availableStart, availableEnd - MINIMUM_CUE_DURATION_MS));
    const endMs = Math.round(clamp(desired.endMs, startMs + MINIMUM_CUE_DURATION_MS, availableEnd));
    if (endMs <= startMs || endMs > durationMs) {
      previousEnd = Math.max(previousEnd, cue.endMs);
      continue;
    }

    const words = applyWords(cue, byId, startMs, endMs).words;
    const actual = boundsFor(words);
    const finalStart = Math.min(startMs, actual.startMs);
    const finalEnd = Math.max(endMs, actual.endMs);
    if (
      finalStart < availableStart ||
      finalEnd > availableEnd ||
      finalEnd - finalStart < MINIMUM_CUE_DURATION_MS
    ) {
      previousEnd = Math.max(previousEnd, cue.endMs);
      continue;
    }

    updated.set(index, {
      ...cue,
      originalTiming: cue.originalTiming ?? { startMs: cue.startMs, endMs: cue.endMs },
      startMs: finalStart,
      endMs: finalEnd,
      words,
    });
    previousEnd = finalEnd;
  }

  if (updated.size === 0) return document;
  const cues = document.cues.map((cue, index) => updated.get(index) ?? cue);
  return { ...document, cues };
}
