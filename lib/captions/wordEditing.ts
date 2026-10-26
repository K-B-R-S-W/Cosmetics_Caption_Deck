import type { CaptionCue, TimedWord } from "./document";

// 40 ms is short enough for fast speech while remaining a manipulable interval
// and roughly one video frame at common 24/25 fps editorial frame rates.
export const MINIMUM_WORD_DURATION_MS = 40;

export type WordTimingEdit =
  | Readonly<{ type: "move"; deltaMs: number }>
  | Readonly<{ type: "resize-start"; timeMs: number }>
  | Readonly<{ type: "resize-end"; timeMs: number }>
  | Readonly<{
      type: "boundary";
      timeMs: number;
      single?: boolean;
      side?: "previous" | "next";
    }>;

export type WordEditConstraints = Readonly<{
  minimumDurationMs?: number;
}>;

export type WordEditIssue = Readonly<{
  code: "WORD_NOT_FOUND" | "NON_FINITE_TIME" | "OUTSIDE_CUE" |
    "WORD_TOO_SHORT" | "WORD_OVERLAP" | "BOUNDARY_NOT_AVAILABLE";
  message: string;
}>;

export type WordEditPlan = Readonly<{
  words: readonly TimedWord[];
  errors: readonly WordEditIssue[];
  warnings: readonly WordEditIssue[];
}>;

function nearestMessage(minimum: number, maximum: number): string {
  return `Use a time from ${minimum} ms through ${maximum} ms.`;
}

export function planWordEdit(
  cue: CaptionCue,
  wordId: string,
  edit: WordTimingEdit,
  constraints: WordEditConstraints = {},
): WordEditPlan {
  const minimum = constraints.minimumDurationMs ?? MINIMUM_WORD_DURATION_MS;
  const index = cue.words.findIndex((word) => word.id === wordId);
  if (index < 0) return {
    words: cue.words,
    errors: [{ code: "WORD_NOT_FOUND", message: "That word is no longer available." }],
    warnings: [],
  };
  const words = cue.words.map((word) => ({ ...word }));
  const word = words[index];
  const previous = words[index - 1];
  const next = words[index + 1];
  const numeric = edit.type === "move" ? edit.deltaMs : edit.timeMs;
  if (!Number.isFinite(numeric) || !Number.isInteger(numeric)) return {
    words: cue.words,
    errors: [{ code: "NON_FINITE_TIME", message: "Enter a whole, finite millisecond value." }],
    warnings: [],
  };

  if (edit.type === "move") {
    word.startMs += edit.deltaMs;
    word.endMs += edit.deltaMs;
  } else if (edit.type === "resize-start") {
    word.startMs = edit.timeMs;
  } else if (edit.type === "resize-end") {
    word.endMs = edit.timeMs;
  } else {
    if (!next) return {
      words: cue.words,
      errors: [{ code: "BOUNDARY_NOT_AVAILABLE", message: "The last word has no following boundary to edit." }],
      warnings: [],
    };
    if (!edit.single || edit.side !== "next") word.endMs = edit.timeMs;
    if (!edit.single || edit.side === "next") next.startMs = edit.timeMs;
  }

  const affected = edit.type === "boundary" && next ? [word, next] : [word];
  const outside = affected.find((item) => item.startMs < cue.startMs || item.endMs > cue.endMs);
  if (outside) return {
    words: cue.words,
    errors: [{
      code: "OUTSIDE_CUE",
      message: `Word timing must stay inside the caption. ${nearestMessage(cue.startMs, cue.endMs)}`,
    }],
    warnings: [],
  };
  const tooShort = affected.find((item) => item.endMs - item.startMs < minimum);
  if (tooShort) return {
    words: cue.words,
    errors: [{
      code: "WORD_TOO_SHORT",
      message: `A word must last at least ${minimum} ms. Nearest valid boundaries are ${tooShort.startMs + minimum} ms after its start or ${tooShort.endMs - minimum} ms before its end.`,
    }],
    warnings: [],
  };
  const overlapIndex = words.findIndex((item, itemIndex) =>
    itemIndex > 0 && item.startMs < words[itemIndex - 1].endMs
  );
  if (overlapIndex >= 0) {
    const left = words[overlapIndex - 1];
    const right = words[overlapIndex];
    return {
      words: cue.words,
      errors: [{
        code: "WORD_OVERLAP",
        message: `Words cannot overlap. The nearest shared boundary is from ${left.startMs + minimum} ms through ${right.endMs - minimum} ms.`,
      }],
      warnings: [],
    };
  }
  return { words, errors: [], warnings: [] };
}

export function freezeWordTiming(words: readonly TimedWord[]): TimedWord[] {
  return words.map((word) => ({ ...word, timingSource: "manual" }));
}

export function countManualTimingCaptions(cues: readonly CaptionCue[]): number {
  return cues.filter((cue) => cue.words.some((word) => word.timingSource === "manual")).length;
}
