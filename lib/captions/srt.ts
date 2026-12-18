import {
  MINIMUM_CUE_DURATION_MS,
  fromTranscriptionResult,
  type CaptionCue,
} from "./document";
import { fm2uni, type LegacyWarning } from "@/lib/legacyFonts/converter";
import { LEGACY_MAPPING_VERSION } from "@/lib/legacyFonts/mappingData";

export const MAX_SRT_BYTES = 1024 * 1024;

export type SrtImportErrorCode =
  | "FILE_TOO_LARGE"
  | "INVALID_UTF8"
  | "NO_VALID_CUES"
  | "VIDEO_DURATION_INVALID";

export type SrtImportError = Readonly<{
  code: SrtImportErrorCode;
  message: string;
}>;

export type ParsedSrtCue = Readonly<{
  sourceIndex: number;
  startMs: number;
  endMs: number;
  text: string;
}>;

export type SrtParseResult =
  | Readonly<{ ok: true; cues: readonly ParsedSrtCue[] }>
  | Readonly<{ ok: false; error: SrtImportError }>;

export type LegacySrtWarning = Readonly<{
  sourceIndex: number;
  warning: LegacyWarning;
}>;

export type LegacySrtParseResult =
  | Readonly<{
      ok: true;
      cues: readonly ParsedSrtCue[];
      originalCues: readonly ParsedSrtCue[];
      warnings: readonly LegacySrtWarning[];
      source: Readonly<{ fontId: "fm-abhaya"; mappingVersion: number }>;
    }>
  | Readonly<{ ok: false; error: SrtImportError }>;

export type SrtAdjustmentReason =
  | "SORTED_BY_START"
  | "CLAMPED_TO_DURATION"
  | "OVERLAP_TRIMMED"
  | "SHORT_EXTENDED"
  | "SHORT_MERGED";

export type SrtAdjustment = Readonly<{
  sourceIndex: number;
  reasons: readonly SrtAdjustmentReason[];
}>;

export type SrtNormalizationResult =
  | Readonly<{
      ok: true;
      cues: readonly ParsedSrtCue[];
      adjustments: readonly SrtAdjustment[];
      adjustedCueCount: number;
    }>
  | Readonly<{ ok: false; error: SrtImportError }>;

const TIMING_LINE = /^\s*(\d+):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d+):(\d{2}):(\d{2})[,.](\d{3})(?:\s+.*)?$/u;

function error(code: SrtImportErrorCode): SrtImportError {
  switch (code) {
    case "FILE_TOO_LARGE":
      return {
        code,
        message: "Choose a Unicode SRT file no larger than 1 MB.",
      };
    case "INVALID_UTF8":
      return {
        code,
        message: "Save this subtitle file as UTF-8, then import it again.",
      };
    case "VIDEO_DURATION_INVALID":
      return {
        code,
        message: "Load a valid video before importing subtitles.",
      };
    case "NO_VALID_CUES":
      return {
        code,
        message: "No valid subtitle cues were found. Check the SRT timestamps and text.",
      };
  }
}

function looksLikeUtf16(bytes: Uint8Array): boolean {
  if (
    bytes.length >= 2 &&
    ((bytes[0] === 0xff && bytes[1] === 0xfe) ||
      (bytes[0] === 0xfe && bytes[1] === 0xff))
  ) {
    return true;
  }
  const sampleLength = Math.min(bytes.length, 256);
  if (sampleLength < 4) return false;
  let evenNulls = 0;
  let oddNulls = 0;
  for (let index = 0; index < sampleLength; index += 1) {
    if (bytes[index] !== 0) continue;
    if (index % 2 === 0) evenNulls += 1;
    else oddNulls += 1;
  }
  return Math.max(evenNulls, oddNulls) >= sampleLength / 4;
}

function timestampMs(parts: readonly string[]): number | null {
  const [hours, minutes, seconds, milliseconds] = parts.map(Number);
  if (
    ![hours, minutes, seconds, milliseconds].every(Number.isFinite) ||
    minutes > 59 ||
    seconds > 59
  ) {
    return null;
  }
  return ((hours * 60 + minutes) * 60 + seconds) * 1_000 + milliseconds;
}

function parseTiming(line: string): { startMs: number; endMs: number } | null {
  const match = TIMING_LINE.exec(line);
  if (!match) return null;
  const startMs = timestampMs(match.slice(1, 5));
  const endMs = timestampMs(match.slice(5, 9));
  if (startMs === null || endMs === null || endMs <= startMs) return null;
  return { startMs, endMs };
}

export function parseUnicodeSrt(bytes: Uint8Array): SrtParseResult {
  if (bytes.byteLength > MAX_SRT_BYTES) {
    return { ok: false, error: error("FILE_TOO_LARGE") };
  }
  if (looksLikeUtf16(bytes)) {
    return { ok: false, error: error("INVALID_UTF8") };
  }

  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, error: error("INVALID_UTF8") };
  }

  const lines = decoded.replace(/^\uFEFF/u, "").replace(/\r\n?|\n/gu, "\n").split("\n");
  const cues: ParsedSrtCue[] = [];
  let lineIndex = 0;
  let sourceIndex = 0;

  while (lineIndex < lines.length) {
    while (lineIndex < lines.length && lines[lineIndex].trim() === "") lineIndex += 1;
    if (lineIndex >= lines.length) break;

    let timing = parseTiming(lines[lineIndex]);
    if (!timing && /^\s*\d+\s*$/u.test(lines[lineIndex])) {
      lineIndex += 1;
      while (lineIndex < lines.length && lines[lineIndex].trim() === "") lineIndex += 1;
      timing = lineIndex < lines.length ? parseTiming(lines[lineIndex]) : null;
    }
    if (!timing) {
      lineIndex += 1;
      continue;
    }

    lineIndex += 1;
    const textLines: string[] = [];
    while (lineIndex < lines.length && lines[lineIndex].trim() !== "") {
      textLines.push(lines[lineIndex]);
      lineIndex += 1;
    }
    const text = textLines.join("\n");
    if (text.trim().length > 0) {
      sourceIndex += 1;
      cues.push({ sourceIndex, ...timing, text });
    }
  }

  return cues.length > 0
    ? { ok: true, cues }
    : { ok: false, error: error("NO_VALID_CUES") };
}

export function parseLegacyFmSrt(bytes: Uint8Array): LegacySrtParseResult {
  if (bytes.byteLength > MAX_SRT_BYTES) return { ok: false, error: error("FILE_TOO_LARGE") };
  if (looksLikeUtf16(bytes)) return { ok: false, error: error("INVALID_UTF8") };
  let legacyText: string;
  try {
    legacyText = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    legacyText = new TextDecoder("windows-1252").decode(bytes);
  }
  const parsed = parseUnicodeSrt(new TextEncoder().encode(legacyText));
  if (!parsed.ok) return parsed;
  const warnings: LegacySrtWarning[] = [];
  const cues = parsed.cues.map((cue) => {
    const converted = fm2uni(cue.text);
    warnings.push(...converted.warnings.map((warning) => ({ sourceIndex: cue.sourceIndex, warning })));
    return { ...cue, text: converted.unicodeText };
  });
  return {
    ok: true,
    cues,
    originalCues: parsed.cues,
    warnings,
    source: { fontId: "fm-abhaya", mappingVersion: LEGACY_MAPPING_VERSION },
  };
}

type MutableCue = {
  sourceIndex: number;
  startMs: number;
  endMs: number;
  text: string;
};

export function normalizeSrtCues(
  input: readonly ParsedSrtCue[],
  videoDurationMs: number,
): SrtNormalizationResult {
  if (!Number.isFinite(videoDurationMs) || videoDurationMs < MINIMUM_CUE_DURATION_MS) {
    return { ok: false, error: error("VIDEO_DURATION_INVALID") };
  }
  if (input.length === 0) {
    return { ok: false, error: error("NO_VALID_CUES") };
  }

  const reasons = new Map<number, Set<SrtAdjustmentReason>>();
  const mark = (sourceIndex: number, reason: SrtAdjustmentReason) => {
    const cueReasons = reasons.get(sourceIndex) ?? new Set<SrtAdjustmentReason>();
    cueReasons.add(reason);
    reasons.set(sourceIndex, cueReasons);
  };
  const sorted: MutableCue[] = input
    .map((cue) => ({ ...cue }))
    .sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
  sorted.forEach((cue, index) => {
    if (cue.sourceIndex !== input[index]?.sourceIndex) mark(cue.sourceIndex, "SORTED_BY_START");
    const originalStart = cue.startMs;
    const originalEnd = cue.endMs;
    cue.startMs = Math.max(0, Math.min(cue.startMs, videoDurationMs - MINIMUM_CUE_DURATION_MS));
    cue.endMs = Math.max(cue.startMs, Math.min(cue.endMs, videoDurationMs));
    if (cue.startMs !== originalStart || cue.endMs !== originalEnd) {
      mark(cue.sourceIndex, "CLAMPED_TO_DURATION");
    }
  });

  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const cue = sorted[index];
    if (cue.startMs < previous.endMs) {
      cue.startMs = previous.endMs;
      mark(cue.sourceIndex, "OVERLAP_TRIMMED");
    }
  }

  let index = 0;
  while (index < sorted.length) {
    const cue = sorted[index];
    if (cue.endMs - cue.startMs >= MINIMUM_CUE_DURATION_MS) {
      index += 1;
      continue;
    }
    const previousEnd = sorted[index - 1]?.endMs ?? 0;
    const nextStart = sorted[index + 1]?.startMs ?? videoDurationMs;
    if (cue.startMs + MINIMUM_CUE_DURATION_MS <= nextStart) {
      cue.endMs = cue.startMs + MINIMUM_CUE_DURATION_MS;
      mark(cue.sourceIndex, "SHORT_EXTENDED");
      index += 1;
      continue;
    }
    if (cue.endMs - MINIMUM_CUE_DURATION_MS >= previousEnd) {
      cue.startMs = cue.endMs - MINIMUM_CUE_DURATION_MS;
      mark(cue.sourceIndex, "SHORT_EXTENDED");
      index += 1;
      continue;
    }
    if (index > 0) {
      const previous = sorted[index - 1];
      previous.endMs = Math.max(previous.endMs, cue.endMs);
      previous.text = `${previous.text}\n${cue.text}`;
      mark(cue.sourceIndex, "SHORT_MERGED");
      sorted.splice(index, 1);
      continue;
    }
    const next = sorted[index + 1];
    if (next) {
      next.startMs = cue.startMs;
      next.text = `${cue.text}\n${next.text}`;
      mark(cue.sourceIndex, "SHORT_MERGED");
      sorted.splice(index, 1);
      continue;
    }
    return { ok: false, error: error("NO_VALID_CUES") };
  }

  const adjustments = [...reasons.entries()]
    .sort(([left], [right]) => left - right)
    .map(([sourceIndex, cueReasons]) => ({
      sourceIndex,
      reasons: [...cueReasons],
    }));
  return {
    ok: true,
    cues: sorted,
    adjustments,
    adjustedCueCount: adjustments.length,
  };
}

export function srtCuesToCaptionCues(
  cues: readonly ParsedSrtCue[],
  createId?: () => string,
  legacyImportSource?: CaptionCue["legacyImportSource"],
): CaptionCue[] {
  return fromTranscriptionResult(
    cues.map((cue) => ({
      s: cue.startMs / 1_000,
      e: cue.endMs / 1_000,
      t: cue.text,
    })),
    createId,
  ).map((cue) => legacyImportSource ? { ...cue, legacyImportSource } : cue);
}

export function formatSrtTimestamp(milliseconds: number): string {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const seconds = Math.floor((milliseconds % 60_000) / 1_000);
  const millis = Math.round(milliseconds % 1_000);
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":") +
    `,${String(millis).padStart(3, "0")}`;
}

export function serializeCaptionCuesToUnicodeSrt(cues: readonly CaptionCue[]): string {
  return cues.map((cue, index) => [
    String(index + 1),
    `${formatSrtTimestamp(cue.startMs)} --> ${formatSrtTimestamp(cue.endMs)}`,
    cue.text,
  ].join("\n")).join("\n\n") + (cues.length > 0 ? "\n" : "");
}
