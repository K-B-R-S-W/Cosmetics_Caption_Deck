import {
  MINIMUM_CUE_DURATION_MS,
  recalculateApproximateWords,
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
  targetCueDurationMs: 600,
  minimumCueDurationMs: MINIMUM_CUE_DURATION_MS,
});

export type RegroupErrorCode =
  | "NO_CAPTIONS"
  | "WORD_TEXT_MISMATCH"
  | "REGROUPING_IMPOSSIBLE";

export type RegroupResult =
  | Readonly<{
      ok: true;
      document: ProjectDocument;
      changed: boolean;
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
    flattened.push(...cue.words.map((word) => ({ word, sourceCue: cue })));
  }
  return monotonicWords(flattened);
}

function monotonicWords(words: readonly SourceWord[]): SourceWord[] {
  const monotonic = words.map((source) => ({
    ...source,
    word: { ...source.word },
  }));
  let clusterStart = 0;
  while (clusterStart < monotonic.length) {
    let clusterEnd = clusterStart + 1;
    let maximumEnd = monotonic[clusterStart].word.endMs;
    while (
      clusterEnd < monotonic.length &&
      monotonic[clusterEnd].word.startMs < maximumEnd
    ) {
      maximumEnd = Math.max(maximumEnd, monotonic[clusterEnd].word.endMs);
      clusterEnd += 1;
    }
    if (clusterEnd - clusterStart > 1) {
      const cluster = monotonic.slice(clusterStart, clusterEnd);
      const startMs = cluster[0].word.startMs;
      const endMs = Math.max(...cluster.map(({ word }) => word.endMs));
      const durationMs = endMs - startMs;
      cluster.forEach(({ word }, index) => {
        word.startMs = startMs + durationMs * index / cluster.length;
        word.endMs = index === cluster.length - 1
          ? endMs
          : startMs + durationMs * (index + 1) / cluster.length;
      });
    }
    clusterStart = clusterEnd;
  }
  return monotonic;
}

function gapBetween(left: SourceWord, right: SourceWord): number {
  return Math.max(0, right.word.startMs - left.word.endMs);
}

function endsSentence(text: string): boolean {
  return /[.!?\u2026\u3002\uff01\uff1f]$/u.test(text);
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
      (previous.word.timingSource === "provider" || previous.word.timingSource === "aligned") &&
      (next.word.timingSource === "provider" || next.word.timingSource === "aligned") &&
      gapMs >= REGROUPING_RULES.providerBreakGapMs
    );
}

function initialGroups(words: readonly SourceWord[], mode: RegroupMode): WordGroup[] {
  const groups: WordGroup[] = [];
  let current: SourceWord[] = [];
  const finish = () => {
    if (current.length === 0) return;
    groups.push({
      words: current,
      startMs: Math.min(...current.map(({ word }) => word.startMs)),
      endMs: Math.max(...current.map(({ word }) => word.endMs)),
    });
    current = [];
  };
  for (const word of words) {
    if (shouldBreakBefore(current, word, mode)) finish();
    current.push(word);
  }
  finish();
  return groups;
}

function groupWordGap(left: WordGroup, right: WordGroup): number {
  return gapBetween(left.words[left.words.length - 1], right.words[0]);
}

function canMerge(left: WordGroup | undefined, right: WordGroup | undefined): boolean {
  return Boolean(
    left && right && groupWordGap(left, right) < REGROUPING_RULES.hardSilentGapMs,
  );
}

function mergeGroups(left: WordGroup, right: WordGroup): WordGroup {
  const words = [...left.words, ...right.words];
  return {
    words,
    startMs: Math.min(...words.map(({ word }) => word.startMs)),
    endMs: Math.max(...words.map(({ word }) => word.endMs)),
  };
}

function extendOrMergeGroups(
  sourceGroups: readonly WordGroup[],
  durationMs: number,
): WordGroup[] | null {
  const groups = sourceGroups.map((group) => ({
    ...group,
    words: [...group.words],
  }));
  let index = 0;
  while (index < groups.length) {
    const group = groups[index];
    const duration = group.endMs - group.startMs;
    if (duration >= REGROUPING_RULES.targetCueDurationMs) {
      index += 1;
      continue;
    }

    const leftLimit = index === 0 ? 0 : groups[index - 1].endMs;
    const rightLimit = index === groups.length - 1
      ? durationMs
      : groups[index + 1].startMs;
    const needed = REGROUPING_RULES.targetCueDurationMs - duration;
    const leftAvailable = Math.max(0, group.startMs - leftLimit);
    const rightAvailable = Math.max(0, rightLimit - group.endMs);
    let takeLeft = Math.min(Math.floor(needed / 2), leftAvailable);
    let takeRight = Math.min(needed - takeLeft, rightAvailable);
    takeLeft += Math.min(needed - takeLeft - takeRight, leftAvailable - takeLeft);
    takeRight += Math.min(needed - takeLeft - takeRight, rightAvailable - takeRight);
    group.startMs -= takeLeft;
    group.endMs += takeRight;

    if (group.endMs - group.startMs >= REGROUPING_RULES.targetCueDurationMs) {
      index += 1;
      continue;
    }

    const left = groups[index - 1];
    const right = groups[index + 1];
    const mergeLeft = canMerge(left, group);
    const mergeRight = canMerge(group, right);
    if (!mergeLeft && !mergeRight) {
      if (group.endMs - group.startMs < REGROUPING_RULES.minimumCueDurationMs) {
        return null;
      }
      index += 1;
      continue;
    }

    const chooseLeft = mergeLeft && (!mergeRight || groupWordGap(left, group) <= groupWordGap(group, right));
    if (chooseLeft) {
      groups.splice(index - 1, 2, mergeGroups(left, group));
      index = Math.max(0, index - 1);
    } else {
      groups.splice(index, 2, mergeGroups(group, right));
    }
  }
  return groups;
}

function makeCue(group: WordGroup): CaptionCue {
  const source = group.words[0].sourceCue;
  const text = group.words.map(({ word }) => word.text).join(" ");
  const cue: CaptionCue = {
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
    text,
    words: group.words.map(({ word }) => ({ ...word })),
  };
  return recalculateApproximateWords(cue);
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
  const groups = extendOrMergeGroups(initialGroups(words, mode), durationMs);
  if (!groups) return { ok: false, error: "REGROUPING_IMPOSSIBLE" };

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
  };
}
