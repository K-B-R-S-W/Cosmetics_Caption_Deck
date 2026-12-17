export const CAPTION_TEXT_LIMITS = Object.freeze({
  codePoints: 200,
  graphemeClusters: 100,
});

export type CaptionTextMeasurement = Readonly<{
  codePoints: number;
  graphemeClusters: number;
}>;

export type CaptionTextLimitResult = Readonly<{
  valid: boolean;
  measurement: CaptionTextMeasurement;
}>;

export type CaptionTextLimitFlag = CaptionTextMeasurement & Readonly<{
  cueId: string;
}>;

export function measureCaptionText(text: string): CaptionTextMeasurement {
  const codePoints = Array.from(text).length;
  const segmenter = new Intl.Segmenter("si", { granularity: "grapheme" });
  const graphemeClusters = Array.from(segmenter.segment(text)).length;
  return { codePoints, graphemeClusters };
}

export function validateCaptionTextLimit(text: string): CaptionTextLimitResult {
  const measurement = measureCaptionText(text);
  return {
    valid: measurement.codePoints <= CAPTION_TEXT_LIMITS.codePoints &&
      measurement.graphemeClusters <= CAPTION_TEXT_LIMITS.graphemeClusters,
    measurement,
  };
}

export function findCaptionTextLimitFlags(
  cues: readonly Readonly<{ id: string; text: string }>[],
): readonly CaptionTextLimitFlag[] {
  return cues.flatMap((cue) => {
    const result = validateCaptionTextLimit(cue.text);
    return result.valid ? [] : [{ cueId: cue.id, ...result.measurement }];
  });
}

export function captionTextLimitWarning(flag: CaptionTextLimitFlag): string {
  if (flag.graphemeClusters > CAPTION_TEXT_LIMITS.graphemeClusters) {
    return `This caption has ${flag.graphemeClusters} characters. The limit is ${CAPTION_TEXT_LIMITS.graphemeClusters}. Shorten it or auto-split it before export.`;
  }
  return `This caption has ${flag.codePoints} Unicode code points. The limit is ${CAPTION_TEXT_LIMITS.codePoints}. Shorten it before export.`;
}

export type CaptionTimeParseResult =
  | Readonly<{ ok: true; milliseconds: number }>
  | Readonly<{ ok: false; message: string }>;

export function parseCaptionTime(value: string): CaptionTimeParseResult {
  const normalized = value.trim().replace(",", ".");
  if (!normalized) return { ok: false, message: "Enter a caption time." };
  const parts = normalized.split(":");
  if (parts.length > 2 || parts.some((part) => part.trim() === "")) {
    return { ok: false, message: "Use seconds or m:ss.mmm." };
  }
  const seconds = Number(parts.at(-1));
  const minutes = parts.length === 2 ? Number(parts[0]) : 0;
  if (
    !Number.isFinite(seconds) || !Number.isFinite(minutes) ||
    seconds < 0 || minutes < 0 ||
    (parts.length === 2 && seconds >= 60)
  ) {
    return { ok: false, message: "Use a valid non-negative time such as 12.345 or 1:02.345." };
  }
  return { ok: true, milliseconds: Math.round((minutes * 60 + seconds) * 1_000) };
}

export function formatCaptionTime(milliseconds: number): string {
  return (milliseconds / 1_000).toFixed(3);
}

export type LongCaptionSplitPiece = Readonly<{
  text: string;
  startMs: number;
  endMs: number;
  wordStartIndex: number;
  wordEndIndex: number;
}>;

export type LongCaptionSplitProposal =
  | Readonly<{ ok: true; pieces: readonly LongCaptionSplitPiece[] }>
  | Readonly<{ ok: false; reason: "NOT_OVER_LIMIT" | "WORD_TEXT_MISMATCH" | "WORD_TOO_LONG" | "TIMING_INVALID"; message: string }>;

function withinCaptionTextLimits(text: string): boolean {
  return validateCaptionTextLimit(text).valid;
}

/**
 * Proposes balanced word-boundary pieces while preserving token order. Timing
 * comes directly from the first and last source words, so every piece remains
 * monotonic and inside the source cue.
 */
export function proposeLongCaptionSplit(cue: CaptionCue): LongCaptionSplitProposal {
  if (validateCaptionTextLimit(cue.text).valid) {
    return { ok: false, reason: "NOT_OVER_LIMIT", message: "This caption is already within the text limit." };
  }
  const tokenMatches = [...cue.text.matchAll(/\S+/gu)];
  const tokens = tokenMatches.map((match) => match[0]);
  if (
    tokens.length !== cue.words.length ||
    tokens.some((token, index) => cue.words[index]?.text !== token)
  ) {
    return {
      ok: false,
      reason: "WORD_TEXT_MISMATCH",
      message: "The caption text and word timing are out of sync. Edit the caption before auto-splitting.",
    };
  }
  const longWord = tokens.find((token) => !withinCaptionTextLimits(token));
  if (longWord) {
    return {
      ok: false,
      reason: "WORD_TOO_LONG",
      message: "One word is longer than the caption limit and cannot be split automatically.",
    };
  }

  const minimumPieceCount = Math.max(
    2,
    Math.ceil(measureCaptionText(cue.text).codePoints / CAPTION_TEXT_LIMITS.codePoints),
    Math.ceil(measureCaptionText(cue.text).graphemeClusters / CAPTION_TEXT_LIMITS.graphemeClusters),
  );
  const targetGraphemes = Math.ceil(measureCaptionText(cue.text).graphemeClusters / minimumPieceCount);
  const ranges: Array<{ start: number; end: number }> = [];
  let start = 0;
  while (start < tokens.length) {
    let bestEnd = start + 1;
    for (let end = start + 1; end <= tokens.length; end += 1) {
      const candidateStart = start === 0 ? 0 : tokenMatches[start].index;
      const candidateEnd = end < tokens.length ? tokenMatches[end].index : cue.text.length;
      const candidate = cue.text.slice(candidateStart, candidateEnd);
      if (!withinCaptionTextLimits(candidate)) break;
      bestEnd = end;
      const remainingWords = tokens.length - end;
      const remainingPieces = minimumPieceCount - ranges.length - 1;
      if (
        measureCaptionText(candidate).graphemeClusters >= targetGraphemes &&
        remainingWords >= remainingPieces
      ) break;
    }
    ranges.push({ start, end: bestEnd });
    start = bestEnd;
  }

  const pieces = ranges.map(({ start: wordStartIndex, end: wordEndIndex }) => {
    const first = cue.words[wordStartIndex];
    const last = cue.words[wordEndIndex - 1];
    const textStart = wordStartIndex === 0 ? 0 : tokenMatches[wordStartIndex].index;
    const textEnd = wordEndIndex < tokens.length
      ? tokenMatches[wordEndIndex].index
      : cue.text.length;
    return {
      text: cue.text.slice(textStart, textEnd),
      startMs: first.startMs,
      endMs: last.endMs,
      wordStartIndex,
      wordEndIndex,
    };
  });
  if (
    pieces.length < 2 ||
    pieces.some((piece) =>
      piece.startMs < cue.startMs || piece.endMs > cue.endMs ||
      piece.endMs <= piece.startMs || !withinCaptionTextLimits(piece.text)
    )
  ) {
    return {
      ok: false,
      reason: "TIMING_INVALID",
      message: "The available word timing cannot produce valid caption pieces.",
    };
  }
  return { ok: true, pieces };
}

export function getCaptionExportBlock(
  cues: readonly Readonly<{ id: string; text: string }>[],
): Readonly<{ blocked: false; flags: readonly [] }> |
  Readonly<{ blocked: true; flags: readonly CaptionTextLimitFlag[]; message: string }> {
  const flags = findCaptionTextLimitFlags(cues);
  if (flags.length === 0) return { blocked: false, flags: [] };
  const numbers = flags.map((flag) => cues.findIndex((cue) => cue.id === flag.cueId) + 1);
  const listed = numbers.length === 1
    ? `Caption ${numbers[0]} is`
    : numbers.length <= 5
      ? `Captions ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)} are`
      : `Captions ${numbers.slice(0, 5).join(", ")} and ${numbers.length - 5} more are`;
  return {
    blocked: true,
    flags,
    message: `${listed} over the text limit. Shorten or split ${flags.length === 1 ? "it" : "them"} before export.`,
  };
}
import type { CaptionCue } from "./document";
