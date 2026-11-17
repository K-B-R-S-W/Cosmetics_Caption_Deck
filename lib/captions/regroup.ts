import {
  MINIMUM_CUE_DURATION_MS,
  type CaptionCue,
  type ProjectDocument,
  type RegroupMode,
  type TimedWord,
} from "./document";

export type { RegroupMode } from "./document";

/** Timing and grouping thresholds from the Phase 2 caption-document contract. */
export const REGROUPING_RULES = Object.freeze({
  autoMaximumWords: 4,
  providerBreakGapMs: 350,
  hardSilentGapMs: 1_000,
  minimumCueDurationMs: MINIMUM_CUE_DURATION_MS,
});

export type RegroupNoticeCode =
  | "REGROUP_MERGED_SHORT_GROUP"
  | "REGROUP_TRIMMED_OVERLAPS";

export type RegroupNotice = Readonly<{
  code: RegroupNoticeCode;
  message: string;
}>;

export type RegroupErrorCode =
  | "NO_CAPTIONS"
  | "WORD_TEXT_MISMATCH"
  | "REGROUPING_IMPOSSIBLE"
  | "OVERLAPPING_CUES";

export type RegroupResult =
  | Readonly<{
      ok: true;
      document: ProjectDocument;
      changed: boolean;
      notices: readonly RegroupNotice[];
    }>
  | Readonly<{
      ok: false;
      error: RegroupErrorCode;
    }>;

type SourceWord = Readonly<{
  word: TimedWord;
  sourceCue: CaptionCue;
}>;

type WordGroup = {
  words: SourceWord[];
  startMs: number;
  endMs: number;
};

function tokens(text: string): string[] {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u) : [];
}

function flattenWords(document: ProjectDocument): SourceWord[] | null {
  const flattened: SourceWord[] = [];
  const cues = [...document.cues].sort(
    (left, right) => left.startMs - right.startMs || left.endMs - right.endMs,
  );
  for (const cue of cues) {
    const cueTokens = tokens(cue.text);
    if (
      cueTokens.length !== cue.words.length ||
      cueTokens.some((token, index) => cue.words[index]?.text !== token)
    ) {
      return null;
    }
    flattened.push(...cue.words.map((word) => ({
      word: { ...word },
      sourceCue: cue,
    })));
  }
  return flattened;
}

function gapBetween(left: SourceWord, right: SourceWord): number {
  return Math.max(0, right.word.startMs - left.word.endMs);
}

function endsSentence(text: string): boolean {
  return /[.!?\u2026\u3002\uff01\uff1f]$/u.test(text);
}

function isProviderTiming(word: TimedWord): boolean {
  return word.timingSource === "provider" || word.timingSource === "aligned";
}

function shouldBreakBefore(
  current: readonly SourceWord[],
  next: SourceWord,
  mode: RegroupMode,
): boolean {
  if (current.length === 0) return false;
  const previous = current[current.length - 1];
  const gapMs = gapBetween(previous, next);
  if (gapMs >= REGROUPING_RULES.hardSilentGapMs) return true;
  if (mode !== "auto") return current.length >= mode;
  return current.length >= REGROUPING_RULES.autoMaximumWords ||
    endsSentence(previous.word.text) ||
    (
      isProviderTiming(previous.word) &&
      isProviderTiming(next.word) &&
      gapMs >= REGROUPING_RULES.providerBreakGapMs
    );
}

function boundsOf(words: readonly SourceWord[]): { startMs: number; endMs: number } {
  return {
    startMs: Math.min(...words.map(({ word }) => word.startMs)),
    endMs: Math.max(...words.map(({ word }) => word.endMs)),
  };
}

function createGroup(words: SourceWord[]): WordGroup {
  return { words, ...boundsOf(words) };
}

function initialGroups(words: readonly SourceWord[], mode: RegroupMode): WordGroup[] {
  const groups: WordGroup[] = [];
  let current: SourceWord[] = [];
  const finish = () => {
    if (current.length === 0) return;
    groups.push(createGroup(current));
    current = [];
  };
  for (const word of words) {
    if (shouldBreakBefore(current, word, mode)) finish();
    current.push(word);
  }
  finish();
  return groups;
}

function describeGroup(words: readonly SourceWord[]): string {
  const text = words.map(({ word }) => word.text).join(" ");
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

function mergeNotice(
  direction: "previous" | "next",
  words: readonly SourceWord[],
): RegroupNotice {
  return {
    code: "REGROUP_MERGED_SHORT_GROUP",
    message: `Merged the short group “${describeGroup(words)}” with the ${direction} group because there was no silence to reach ${MINIMUM_CUE_DURATION_MS} ms.`,
  };
}

function mergeGroups(left: WordGroup, right: WordGroup): WordGroup {
  return createGroup([...left.words, ...right.words]);
}

function padAndMergeShortGroups(
  sourceGroups: readonly WordGroup[],
  durationMs: number,
): { groups: WordGroup[]; notices: RegroupNotice[] } | { error: RegroupErrorCode } {
  const groups = sourceGroups.map((group) => ({
    ...group,
    words: [...group.words],
  }));
  const notices: RegroupNotice[] = [];
  let index = 0;

  while (index < groups.length) {
    const group = groups[index];
    if (group.endMs - group.startMs >= MINIMUM_CUE_DURATION_MS) {
      index += 1;
      continue;
    }

    const nextStart = index + 1 < groups.length
      ? groups[index + 1].startMs
      : durationMs;
    const rightLimit = Math.max(group.endMs, Math.min(nextStart, durationMs));
    const rightSilence = Math.max(0, rightLimit - group.endMs);
    const needed = MINIMUM_CUE_DURATION_MS - (group.endMs - group.startMs);
    const pad = Math.min(needed, rightSilence);
    group.endMs += pad;
    if (group.endMs - group.startMs >= MINIMUM_CUE_DURATION_MS) {
      index += 1;
      continue;
    }

    const previous = index > 0 ? groups[index - 1] : undefined;
    const next = index + 1 < groups.length ? groups[index + 1] : undefined;
    if (!previous && !next) {
      if (group.endMs - group.startMs < MINIMUM_CUE_DURATION_MS) {
        return { error: "REGROUPING_IMPOSSIBLE" };
      }
      index += 1;
      continue;
    }

    const shortWords = group.words;
    const choosePrevious = previous !== undefined &&
      (!next || previous.words.length <= next.words.length);
    if (choosePrevious && previous) {
      groups.splice(index - 1, 2, mergeGroups(previous, group));
      notices.push(mergeNotice("previous", shortWords));
      index = Math.max(0, index - 1);
    } else if (next) {
      groups.splice(index, 2, mergeGroups(group, next));
      notices.push(mergeNotice("next", shortWords));
    } else {
      return { error: "REGROUPING_IMPOSSIBLE" };
    }
  }

  return { groups, notices };
}

function trimGroupBoundaryOverlaps(
  groups: readonly WordGroup[],
): { trims: number; maxTrimMs: number } | { error: RegroupErrorCode } {
  let trims = 0;
  let maxTrimMs = 0;

  for (let index = 0; index + 1 < groups.length; index += 1) {
    const left = groups[index];
    const right = groups[index + 1];
    if (left.endMs <= right.startMs) continue;

    let boundaryTrim = 0;
    let guard = 0;
    while (left.endMs > right.startMs && guard < 100) {
      guard += 1;
      let overhangingIndex = -1;
      for (let wordIndex = left.words.length - 1; wordIndex >= 0; wordIndex -= 1) {
        if (left.words[wordIndex].word.endMs > right.startMs) {
          overhangingIndex = wordIndex;
          break;
        }
      }
      if (overhangingIndex < 0) break;

      const earlier = left.words[overhangingIndex];
      const later = right.words[0];
      const overlapMs = earlier.word.endMs - later.word.startMs;
      if (overlapMs <= 0) break;

      if (earlier.word.timingSource === "manual" && later.word.timingSource === "manual") {
        return { error: "OVERLAPPING_CUES" };
      }

      if (earlier.word.timingSource === "manual") {
        if (later.word.endMs <= earlier.word.endMs) {
          return { error: "OVERLAPPING_CUES" };
        }
        later.word.startMs = earlier.word.endMs;
      } else {
        if (earlier.word.startMs >= later.word.startMs) {
          return { error: "OVERLAPPING_CUES" };
        }
        earlier.word.endMs = later.word.startMs;
      }

      boundaryTrim = Math.max(boundaryTrim, overlapMs);
      Object.assign(left, boundsOf(left.words));
      Object.assign(right, boundsOf(right.words));
    }

    if (boundaryTrim > 0) {
      trims += 1;
      maxTrimMs = Math.max(maxTrimMs, boundaryTrim);
    }
  }

  return { trims, maxTrimMs };
}

function makeCue(group: WordGroup): CaptionCue {
  const source = group.words[0].sourceCue;
  return {
    ...source,
    originalTiming: undefined,
    highlightOverride: source.highlightOverride
      ? structuredClone(source.highlightOverride)
      : undefined,
    wordTimingOverride: source.wordTimingOverride
      ? { ...source.wordTimingOverride }
      : undefined,
    id: `regroup-${group.words[0].word.id}`,
    startMs: group.startMs,
    endMs: group.endMs,
    text: group.words.map(({ word }) => word.text).join(" "),
    words: group.words.map(({ word }) => ({ ...word })),
  };
}

function cuesEqual(left: readonly CaptionCue[], right: readonly CaptionCue[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function regroupCues(
  document: ProjectDocument,
  mode: RegroupMode,
  options: Readonly<{ videoDurationMs?: number }> = {},
): RegroupResult {
  if (document.cues.length === 0) return { ok: false, error: "NO_CAPTIONS" };
  const words = flattenWords(document);
  if (!words || words.length === 0) {
    return { ok: false, error: "WORD_TEXT_MISMATCH" };
  }
  const inferredDuration = Math.max(...document.cues.map((cue) => cue.endMs));
  const durationMs = Math.max(inferredDuration, options.videoDurationMs ?? 0);

  let groups = initialGroups(words, mode);
  const mergeNotices: RegroupNotice[] = [];
  let trims = 0;
  let maxTrimMs = 0;
  for (let pass = 0; pass < 4; pass += 1) {
    const padded = padAndMergeShortGroups(groups, durationMs);
    if ("error" in padded) return { ok: false, error: padded.error };
    groups = padded.groups;
    mergeNotices.push(...padded.notices);

    const trimmed = trimGroupBoundaryOverlaps(groups);
    if ("error" in trimmed) return { ok: false, error: trimmed.error };
    trims += trimmed.trims;
    maxTrimMs = Math.max(maxTrimMs, trimmed.maxTrimMs);

    if (!groups.some(
      (group) => group.endMs - group.startMs < MINIMUM_CUE_DURATION_MS,
    )) {
      break;
    }
  }

  if (groups.some(
    (group) => group.endMs - group.startMs < MINIMUM_CUE_DURATION_MS,
  )) {
    return { ok: false, error: "REGROUPING_IMPOSSIBLE" };
  }

  const notices = [...mergeNotices];
  if (trims > 0) {    notices.push({
      code: "REGROUP_TRIMMED_OVERLAPS",
      message: `Trimmed ${trims} overlapping word ${trims === 1 ? "boundary" : "boundaries"} (largest ${maxTrimMs} ms) so captions do not overlap.`,
    });
  }

  const cues = groups.map(makeCue);
  const selectedFirstWordId = document.cues.find(
    (cue) => cue.id === document.selectedCueId,
  )?.words[0]?.id;
  const selectedCueId = selectedFirstWordId
    ? cues.find((cue) => cue.words.some((word) => word.id === selectedFirstWordId))?.id ?? null
    : null;
  const nextDocument = { ...document, cues, selectedCueId, wordGrouping: mode };
  return {
    ok: true,
    document: nextDocument,
    changed: !cuesEqual(document.cues, cues) ||
      document.selectedCueId !== selectedCueId ||
      document.wordGrouping !== mode,
    notices,
  };
}
