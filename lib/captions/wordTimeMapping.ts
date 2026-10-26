import type { CaptionCue, TimedWord } from "./document";

function approximateWord(
  word: TimedWord,
  index: number,
  count: number,
  startMs: number,
  endMs: number,
): TimedWord {
  const duration = endMs - startMs;
  return {
    ...word,
    startMs: startMs + Math.round(duration * index / count),
    endMs: startMs + Math.round(duration * (index + 1) / count),
  };
}

/**
 * Maps provider/manual words with the same transform as their cue while
 * redistributing approximate words, preserving the existing timing provenance.
 */
export function mapWordsForCueTiming(
  cue: CaptionCue,
  startMs: number,
  endMs: number,
  mapTime: (timeMs: number) => number,
): TimedWord[] {
  return cue.words.map((word, index) => word.timingSource === "approximate"
    ? approximateWord(word, index, cue.words.length, startMs, endMs)
    : {
      ...word,
      startMs: Math.max(startMs, Math.min(endMs, Math.round(mapTime(word.startMs)))),
      endMs: Math.max(startMs, Math.min(endMs, Math.round(mapTime(word.endMs)))),
    });
}

export function affineTimeMapper(
  oldStartMs: number,
  oldEndMs: number,
  newStartMs: number,
  newEndMs: number,
): (timeMs: number) => number {
  const oldDuration = oldEndMs - oldStartMs;
  const scale = oldDuration > 0 ? (newEndMs - newStartMs) / oldDuration : 0;
  return (timeMs) => Math.round(newStartMs + (timeMs - oldStartMs) * scale);
}

export function retimeCue(
  cue: CaptionCue,
  startMs: number,
  endMs: number,
  mapTime: (timeMs: number) => number,
): CaptionCue {
  return {
    ...cue,
    originalTiming: cue.originalTiming ?? { startMs: cue.startMs, endMs: cue.endMs },
    startMs,
    endMs,
    words: mapWordsForCueTiming(cue, startMs, endMs, mapTime),
  };
}
