import {
  MINIMUM_CUE_DURATION_MS,
  type CaptionCue,
  type TimedWord,
} from "./document";

export type RangeTimingErrorCode =
  | "NON_FINITE_INPUT"
  | "RANGE_NOT_CONTIGUOUS"
  | "START_NEGATIVE"
  | "END_PAST_DURATION"
  | "CUE_TOO_SHORT"
  | "OUTSIDE_OVERLAP";

export type RangeTimingIssue<TCode extends string = RangeTimingErrorCode | "READING_SPEED_REVIEW"> = Readonly<{
  code: TCode;
  message: string;
  cueId?: string;
}>;

export type RangeTimingSummary = Readonly<{
  cueCount: number;
  oldStartMs: number;
  oldEndMs: number;
  newStartMs: number;
  newEndMs: number;
  deltaMs?: number;
  scale?: number;
}>;

export type RangeTimingPlan = Readonly<{
  cues: readonly CaptionCue[];
  errors: readonly RangeTimingIssue<RangeTimingErrorCode>[];
  warnings: readonly RangeTimingIssue<"READING_SPEED_REVIEW">[];
  summary: RangeTimingSummary;
}>;

type ResolvedRange = Readonly<{
  startIndex: number;
  endIndex: number;
  range: readonly CaptionCue[];
}>;

const GRAPHEME_SEGMENTER = new Intl.Segmenter("si", { granularity: "grapheme" });

export function contiguousRangeIds(
  cues: readonly Pick<CaptionCue, "id">[],
  anchorId: string | null,
  focusId: string | null,
): readonly string[] {
  if (!anchorId || !focusId) return [];
  const anchorIndex = cues.findIndex((cue) => cue.id === anchorId);
  const focusIndex = cues.findIndex((cue) => cue.id === focusId);
  if (anchorIndex < 0 || focusIndex < 0) return [];
  return cues
    .slice(Math.min(anchorIndex, focusIndex), Math.max(anchorIndex, focusIndex) + 1)
    .map((cue) => cue.id);
}

function emptySummary(): RangeTimingSummary {
  return { cueCount: 0, oldStartMs: 0, oldEndMs: 0, newStartMs: 0, newEndMs: 0 };
}

function resolveRange(cues: readonly CaptionCue[], rangeIds: readonly string[]):
  | Readonly<{ ok: true; value: ResolvedRange }>
  | Readonly<{ ok: false; error: RangeTimingIssue<RangeTimingErrorCode> }> {
  const uniqueIds = [...new Set(rangeIds)];
  const selectedIds = new Set(uniqueIds);
  const cueIndexes = new Map(cues.map((cue, index) => [cue.id, index]));
  const indexes = uniqueIds.map((id) => cueIndexes.get(id) ?? -1);
  if (uniqueIds.length === 0 || indexes.some((index) => index < 0)) {
    return {
      ok: false,
      error: { code: "RANGE_NOT_CONTIGUOUS", message: "Select a contiguous caption range." },
    };
  }
  const startIndex = Math.min(...indexes);
  const endIndex = Math.max(...indexes);
  if (
    endIndex - startIndex + 1 !== uniqueIds.length ||
    cues.slice(startIndex, endIndex + 1).some((cue) => !selectedIds.has(cue.id))
  ) {
    return {
      ok: false,
      error: { code: "RANGE_NOT_CONTIGUOUS", message: "The selected captions must be next to each other." },
    };
  }
  return { ok: true, value: { startIndex, endIndex, range: cues.slice(startIndex, endIndex + 1) } };
}

function approximateWord(word: TimedWord, index: number, count: number, cue: CaptionCue): TimedWord {
  const duration = cue.endMs - cue.startMs;
  return {
    ...word,
    startMs: cue.startMs + Math.round(duration * index / count),
    endMs: cue.startMs + Math.round(duration * (index + 1) / count),
  };
}

function retimeCue(
  cue: CaptionCue,
  startMs: number,
  endMs: number,
  mapTime: (timeMs: number) => number,
): CaptionCue {
  const next = {
    ...cue,
    originalTiming: cue.originalTiming ?? { startMs: cue.startMs, endMs: cue.endMs },
    startMs,
    endMs,
  };
  return {
    ...next,
    words: cue.words.map((word, index) => word.timingSource === "approximate"
      ? approximateWord(word, index, cue.words.length, next)
      : {
        ...word,
        startMs: mapTime(word.startMs),
        endMs: mapTime(word.endMs),
      }),
  };
}

function warningsFor(cues: readonly CaptionCue[]): RangeTimingIssue<"READING_SPEED_REVIEW">[] {
  return cues.flatMap((cue) => {
    const graphemes = Array.from(GRAPHEME_SEGMENTER.segment(cue.text)).length;
    if (graphemes === 0) return [];
    const millisecondsPerCharacter = (cue.endMs - cue.startMs) / graphemes;
    return millisecondsPerCharacter < 35 || millisecondsPerCharacter > 650
      ? [{
        code: "READING_SPEED_REVIEW" as const,
        cueId: cue.id,
        message: "Review this caption after the timing change; its reading time changes substantially.",
      }]
      : [];
  });
}

function validatePlannedRange(
  allCues: readonly CaptionCue[],
  resolved: ResolvedRange,
  plannedRange: readonly CaptionCue[],
  videoDurationMs: number,
  summary: RangeTimingSummary,
): RangeTimingIssue<RangeTimingErrorCode>[] {
  const errors: RangeTimingIssue<RangeTimingErrorCode>[] = [];
  const first = plannedRange[0];
  const last = plannedRange.at(-1)!;
  if (first.startMs < 0) {
    errors.push({
      code: "START_NEGATIVE",
      message: `The earliest allowed start is 0.000 seconds; shift at most ${(summary.oldStartMs / 1_000).toFixed(3)} seconds earlier.`,
    });
  }
  if (last.endMs > videoDurationMs) {
    errors.push({
      code: "END_PAST_DURATION",
      message: `The latest allowed end is ${(videoDurationMs / 1_000).toFixed(3)} seconds; shift at most ${((videoDurationMs - summary.oldEndMs) / 1_000).toFixed(3)} seconds later.`,
    });
  }
  const tooShort = plannedRange.find((cue) => cue.endMs - cue.startMs < MINIMUM_CUE_DURATION_MS);
  if (tooShort) {
    errors.push({
      code: "CUE_TOO_SHORT",
      cueId: tooShort.id,
      message: `Caption timing cannot be shorter than ${MINIMUM_CUE_DURATION_MS} ms. Increase the range span.`,
    });
  }
  const previous = allCues[resolved.startIndex - 1];
  const next = allCues[resolved.endIndex + 1];
  if (previous && first.startMs < previous.endMs) {
    errors.push({
      code: "OUTSIDE_OVERLAP",
      message: `The previous caption ends at ${(previous.endMs / 1_000).toFixed(3)} seconds. That is the earliest allowed range start.`,
    });
  }
  if (next && last.endMs > next.startMs) {
    errors.push({
      code: "OUTSIDE_OVERLAP",
      message: `The next caption starts at ${(next.startMs / 1_000).toFixed(3)} seconds. That is the latest allowed range end.`,
    });
  }
  return errors;
}

export function planShift(
  cues: readonly CaptionCue[],
  rangeIds: readonly string[],
  deltaMs: number,
  videoDurationMs: number,
): RangeTimingPlan {
  const resolved = resolveRange(cues, rangeIds);
  if (!resolved.ok) return { cues, errors: [resolved.error], warnings: [], summary: emptySummary() };
  const range = resolved.value.range;
  const oldStartMs = range[0].startMs;
  const oldEndMs = range.at(-1)!.endMs;
  const summary: RangeTimingSummary = {
    cueCount: range.length,
    oldStartMs,
    oldEndMs,
    newStartMs: oldStartMs + deltaMs,
    newEndMs: oldEndMs + deltaMs,
    deltaMs,
  };
  if (!Number.isFinite(deltaMs) || !Number.isFinite(videoDurationMs)) {
    return {
      cues,
      errors: [{ code: "NON_FINITE_INPUT", message: "Enter a finite shift amount." }],
      warnings: [],
      summary,
    };
  }
  const roundedDelta = Math.round(deltaMs);
  const plannedRange = range.map((cue) => retimeCue(
    cue,
    cue.startMs + roundedDelta,
    cue.endMs + roundedDelta,
    (timeMs) => timeMs + roundedDelta,
  ));
  const errors = validatePlannedRange(cues, resolved.value, plannedRange, videoDurationMs, summary);
  const planned = errors.length === 0
    ? cues.map((cue, index) => index >= resolved.value.startIndex && index <= resolved.value.endIndex
      ? plannedRange[index - resolved.value.startIndex]
      : cue)
    : cues;
  return { cues: planned, errors, warnings: warningsFor(plannedRange), summary: { ...summary, newStartMs: plannedRange[0].startMs, newEndMs: plannedRange.at(-1)!.endMs } };
}

export function planStretch(
  cues: readonly CaptionCue[],
  firstId: string,
  lastId: string,
  newStartMs: number,
  newEndMs: number,
  videoDurationMs: number,
): RangeTimingPlan {
  const firstIndex = cues.findIndex((cue) => cue.id === firstId);
  const lastIndex = cues.findIndex((cue) => cue.id === lastId);
  const low = Math.min(firstIndex, lastIndex);
  const high = Math.max(firstIndex, lastIndex);
  const rangeIds = low < 0 ? [] : cues.slice(low, high + 1).map((cue) => cue.id);
  const resolved = resolveRange(cues, rangeIds);
  if (!resolved.ok) return { cues, errors: [resolved.error], warnings: [], summary: emptySummary() };
  const range = resolved.value.range;
  const oldStartMs = range[0].startMs;
  const oldEndMs = range.at(-1)!.endMs;
  const scale = (newEndMs - newStartMs) / (oldEndMs - oldStartMs);
  const summary: RangeTimingSummary = {
    cueCount: range.length,
    oldStartMs,
    oldEndMs,
    newStartMs,
    newEndMs,
    scale,
  };
  if (![newStartMs, newEndMs, videoDurationMs, scale].every(Number.isFinite)) {
    return {
      cues,
      errors: [{ code: "NON_FINITE_INPUT", message: "Enter finite range start and end times." }],
      warnings: [],
      summary,
    };
  }
  const mapTime = (timeMs: number) => Math.round(newStartMs + (timeMs - oldStartMs) * scale);
  const plannedRange = range.map((cue) => retimeCue(
    cue,
    mapTime(cue.startMs),
    mapTime(cue.endMs),
    mapTime,
  ));
  // Pin the anchors exactly after rounding the proportional interior.
  plannedRange[0] = { ...plannedRange[0], startMs: Math.round(newStartMs) };
  plannedRange[plannedRange.length - 1] = {
    ...plannedRange.at(-1)!,
    endMs: Math.round(newEndMs),
  };
  const errors = newEndMs <= newStartMs
    ? [{ code: "CUE_TOO_SHORT" as const, message: "The range end must be after its start and leave every caption at least 300 ms." }]
    : validatePlannedRange(cues, resolved.value, plannedRange, videoDurationMs, summary);
  const planned = errors.length === 0
    ? cues.map((cue, index) => index >= resolved.value.startIndex && index <= resolved.value.endIndex
      ? plannedRange[index - resolved.value.startIndex]
      : cue)
    : cues;
  return { cues: planned, errors, warnings: warningsFor(plannedRange), summary: { ...summary, newStartMs: plannedRange[0].startMs, newEndMs: plannedRange.at(-1)!.endMs } };
}

export function restoreRangeCueTiming(cue: CaptionCue): CaptionCue {
  if (!cue.originalTiming) return cue;
  const original = cue.originalTiming;
  const currentDuration = cue.endMs - cue.startMs;
  const originalDuration = original.endMs - original.startMs;
  const mapTime = (timeMs: number) => currentDuration > 0
    ? Math.round(original.startMs + (timeMs - cue.startMs) * originalDuration / currentDuration)
    : original.startMs;
  const restored = { ...cue, startMs: original.startMs, endMs: original.endMs };
  return {
    ...restored,
    words: cue.words.map((word, index) => word.timingSource === "approximate"
      ? approximateWord(word, index, cue.words.length, restored)
      : { ...word, startMs: mapTime(word.startMs), endMs: mapTime(word.endMs) }),
  };
}
