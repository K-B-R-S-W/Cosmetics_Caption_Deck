import { resolveTranscribedWords, type TranscribedTiming } from "./wordTiming";

export type CaptionCue = Readonly<{
  s: number;
  e: number;
  t: string;
}> & TranscribedTiming;

export type ValidatedCaptionResult = Readonly<{
  version: 1;
  captions: readonly CaptionCue[];
}>;

export type ValidatedWav = Readonly<{
  bytes: Uint8Array;
  durationSeconds: number;
  sampleRate: 16_000;
  channels: 1;
  bitsPerSample: 16;
}>;

const MAX_CAPTIONS = 2_000;
const MAX_CAPTION_TEXT_LENGTH = 4_000;
const MIN_CUE_SECONDS = 0.3;
// Model timestamps are slightly sloppy. Overlaps up to this are trimmed away;
// anything larger means the timing cannot be trusted and the job fails.
const MAX_REPAIRABLE_OVERLAP_SECONDS = 0.5;
// A short cue with no free space around it joins a neighbour this close.
const MAX_MERGE_GAP_SECONDS = 1;
const WAV_HEADER_MINIMUM = 44;

export const TRANSCRIPTION_VALIDATION_REASONS = [
  "AUDIO_DURATION_INVALID",
  "JSON_PARSE",
  "NOT_ARRAY",
  "EMPTY_CUES",
  "TOO_MANY_CUES",
  "CUE_NOT_OBJECT",
  "TIMESTAMP_TYPE",
  "START_NEGATIVE",
  "OVERLAP",
  "CUE_TOO_SHORT",
  "END_PAST_DURATION",
  "TEXT_EMPTY",
  "TEXT_TOO_LONG",
  "BAD_TIMESTAMP_FORMAT",
  "OUTPUT_TRUNCATED",
] as const;

export type TranscriptionValidationReason =
  (typeof TRANSCRIPTION_VALIDATION_REASONS)[number];

export type TranscriptionTimingDiagnostics = Readonly<{
  offendingStart: number;
  offendingEnd: number;
  previousEnd: number;
  audioDurationSeconds: number;
  maxEnd: number;
  endPastDurationCount: number;
  endsNonDecreasing: boolean;
}>;

export class TranscriptionValidationError extends Error {
  readonly offendingStart?: number;
  readonly offendingEnd?: number;
  readonly previousEnd?: number;
  readonly audioDurationSeconds?: number;
  readonly maxEnd?: number;
  readonly endPastDurationCount?: number;
  readonly endsNonDecreasing?: boolean;

  constructor(
    readonly code: "AUDIO_INVALID" | "RESULT_INVALID",
    readonly reason?: TranscriptionValidationReason,
    readonly cueIndex?: number,
    readonly cueCount?: number,
    diagnostics?: TranscriptionTimingDiagnostics,
  ) {
    super(code);
    this.name = "TranscriptionValidationError";
    if (diagnostics) Object.assign(this, diagnostics);
  }
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function summarizeCueTimings(
  candidate: readonly unknown[],
  audioDurationSeconds: number,
): Pick<
  TranscriptionTimingDiagnostics,
  "maxEnd" | "endPastDurationCount" | "endsNonDecreasing"
> {
  let maxEnd = Number.NEGATIVE_INFINITY;
  let endPastDurationCount = 0;
  let priorNumericEnd: number | undefined;
  let endsNonDecreasing = true;

  for (const item of candidate) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const start = record.start ?? record.s;
    const end = record.end ?? record.e;
    if (
      typeof start !== "number" ||
      typeof end !== "number" ||
      !Number.isFinite(start) ||
      !Number.isFinite(end)
    ) continue;

    maxEnd = Math.max(maxEnd, end);
    if (end > audioDurationSeconds + 0.25) endPastDurationCount += 1;
    if (priorNumericEnd !== undefined && end < priorNumericEnd) {
      endsNonDecreasing = false;
    }
    priorNumericEnd = end;
  }

  return {
    maxEnd: roundToTenth(maxEnd),
    endPastDurationCount,
    endsNonDecreasing,
  };
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

export function validatePcmWav(
  buffer: ArrayBuffer,
  expectedBytes: number,
): ValidatedWav {
  const bytes = new Uint8Array(buffer);
  if (
    !Number.isSafeInteger(expectedBytes) ||
    expectedBytes <= 0 ||
    bytes.byteLength !== expectedBytes ||
    bytes.byteLength < WAV_HEADER_MINIMUM ||
    readAscii(bytes, 0, 4) !== "RIFF" ||
    readAscii(bytes, 8, 4) !== "WAVE"
  ) {
    throw new TranscriptionValidationError("AUDIO_INVALID");
  }

  const view = new DataView(buffer);
  let offset = 12;
  let format: number | undefined;
  let channels: number | undefined;
  let sampleRate: number | undefined;
  let bitsPerSample: number | undefined;
  let blockAlign: number | undefined;
  let dataBytes: number | undefined;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkLength = view.getUint32(offset + 4, true);
    const dataOffset = offset + 8;
    if (dataOffset + chunkLength > bytes.byteLength) {
      throw new TranscriptionValidationError("AUDIO_INVALID");
    }

    if (chunkId === "fmt " && chunkLength >= 16) {
      format = view.getUint16(dataOffset, true);
      channels = view.getUint16(dataOffset + 2, true);
      sampleRate = view.getUint32(dataOffset + 4, true);
      blockAlign = view.getUint16(dataOffset + 12, true);
      bitsPerSample = view.getUint16(dataOffset + 14, true);
    } else if (chunkId === "data") {
      dataBytes = chunkLength;
    }

    offset = dataOffset + chunkLength + (chunkLength % 2);
  }

  if (
    format !== 1 ||
    channels !== 1 ||
    sampleRate !== 16_000 ||
    bitsPerSample !== 16 ||
    blockAlign !== 2 ||
    dataBytes === undefined ||
    dataBytes <= 0 ||
    dataBytes % blockAlign !== 0
  ) {
    throw new TranscriptionValidationError("AUDIO_INVALID");
  }

  return {
    bytes,
    durationSeconds: dataBytes / (sampleRate * blockAlign),
    sampleRate: 16_000,
    channels: 1,
    bitsPerSample: 16,
  };
}

function unwrapJson(text: string): unknown {
  const trimmed = text.trim();
  const unfenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)?.[1] ?? trimmed;
  try {
    return JSON.parse(unfenced);
  } catch {
    throw new TranscriptionValidationError("RESULT_INVALID", "JSON_PARSE");
  }
}

type DraftCue = {
  start: number;
  end: number;
  text: string;
  words: unknown;
  cueIndex: number;
  rawStart: number;
  rawEnd: number;
};

const TIME_EPSILON = 1e-9;

function toMillis(seconds: number): number {
  return Math.round(seconds * 1_000) / 1_000;
}

function longEnough(start: number, end: number): boolean {
  return end - start >= MIN_CUE_SECONDS - TIME_EPSILON;
}

function mergeCues(left: DraftCue, right: DraftCue): DraftCue {
  return {
    ...left,
    end: right.end,
    rawEnd: right.rawEnd,
    text: `${left.text} ${right.text}`,
    words: Array.isArray(left.words) && Array.isArray(right.words)
      ? [...left.words, ...right.words]
      : undefined,
  };
}

export function validateCaptionResult(
  text: string,
  audioDurationSeconds: number,
): ValidatedCaptionResult {
  if (!Number.isFinite(audioDurationSeconds) || audioDurationSeconds <= 0) {
    throw new TranscriptionValidationError(
      "RESULT_INVALID",
      "AUDIO_DURATION_INVALID",
    );
  }

  const parsed = unwrapJson(text);
  const candidate = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { captions?: unknown }).captions)
      ? (parsed as { captions: unknown[] }).captions
      : null;

  if (!candidate) {
    throw new TranscriptionValidationError("RESULT_INVALID", "NOT_ARRAY");
  }
  if (candidate.length === 0) {
    throw new TranscriptionValidationError("RESULT_INVALID", "EMPTY_CUES", undefined, 0);
  }
  if (candidate.length > MAX_CAPTIONS) {
    throw new TranscriptionValidationError(
      "RESULT_INVALID",
      "TOO_MANY_CUES",
      undefined,
      candidate.length,
    );
  }

  const timingDiagnostics = (
    start: number,
    end: number,
    previousEnd: number,
  ): TranscriptionTimingDiagnostics => ({
    offendingStart: roundToTenth(start),
    offendingEnd: roundToTenth(end),
    previousEnd: roundToTenth(previousEnd),
    audioDurationSeconds: roundToTenth(audioDurationSeconds),
    ...summarizeCueTimings(candidate, audioDurationSeconds),
  });

  const cues: DraftCue[] = [];
  candidate.forEach((item, cueIndex) => {
    if (!item || typeof item !== "object") {
      throw new TranscriptionValidationError(
        "RESULT_INVALID",
        "CUE_NOT_OBJECT",
        cueIndex,
        candidate.length,
      );
    }
    const record = item as Record<string, unknown>;
    const rawStart = record.start ?? record.s;
    const end = record.end ?? record.e;
    const rawText = record.text ?? record.t;
    const captionText = typeof rawText === "string" ? rawText.trim() : "";
    const previous = cues.at(-1);
    const previousEnd = previous?.end ?? 0;
    const invalidCue = (
      reason: TranscriptionValidationReason,
      includeTimingDiagnostics = false,
    ): never => {
      throw new TranscriptionValidationError(
        "RESULT_INVALID",
        reason,
        cueIndex,
        candidate.length,
        includeTimingDiagnostics &&
          typeof rawStart === "number" &&
          typeof end === "number"
          ? timingDiagnostics(rawStart, end, previousEnd)
          : undefined,
      );
    };
    if (
      typeof rawStart !== "number" ||
      typeof end !== "number" ||
      !Number.isFinite(rawStart) ||
      !Number.isFinite(end)
    ) {
      return invalidCue("TIMESTAMP_TYPE");
    }
    if (rawStart < 0) {
      return invalidCue("START_NEGATIVE");
    }
    let start = rawStart;
    if (start < previousEnd) {
      if (
        !previous ||
        previousEnd - start > MAX_REPAIRABLE_OVERLAP_SECONDS + TIME_EPSILON ||
        end <= previousEnd
      ) {
        return invalidCue("OVERLAP", true);
      }
      if (longEnough(previous.start, start)) previous.end = start;
      else start = previousEnd;
    }
    if (end <= start) {
      return invalidCue("CUE_TOO_SHORT", true);
    }
    if (end > audioDurationSeconds + 0.25) {
      return invalidCue("END_PAST_DURATION", true);
    }
    if (captionText.length === 0) {
      return invalidCue("TEXT_EMPTY");
    }
    if (captionText.length > MAX_CAPTION_TEXT_LENGTH) {
      return invalidCue("TEXT_TOO_LONG");
    }
    cues.push({
      start,
      end,
      text: captionText,
      words: record.words,
      cueIndex,
      rawStart,
      rawEnd: end,
    });
  });

  for (let index = 0; index < cues.length;) {
    const cue = cues[index];
    if (longEnough(cue.start, cue.end)) {
      index += 1;
      continue;
    }
    const previous = cues[index - 1];
    const next = cues[index + 1];
    const floor = previous?.end ?? 0;
    const ceiling = next ? next.start : audioDurationSeconds;
    const end = Math.max(cue.end, Math.min(toMillis(cue.start + MIN_CUE_SECONDS), ceiling));
    const start = Math.min(cue.start, Math.max(toMillis(end - MIN_CUE_SECONDS), floor));
    if (longEnough(start, end)) {
      cue.start = start;
      cue.end = end;
      index += 1;
      continue;
    }

    const fits = (left: DraftCue, right: DraftCue) =>
      right.start - left.end <= MAX_MERGE_GAP_SECONDS &&
      left.text.length + right.text.length + 1 <= MAX_CAPTION_TEXT_LENGTH;
    if (previous && fits(previous, cue)) {
      cues.splice(index - 1, 2, mergeCues(previous, cue));
      index -= 1;
    } else if (next && fits(cue, next)) {
      cues.splice(index, 2, mergeCues(cue, next));
    } else {
      throw new TranscriptionValidationError(
        "RESULT_INVALID",
        "CUE_TOO_SHORT",
        cue.cueIndex,
        candidate.length,
        timingDiagnostics(cue.rawStart, cue.rawEnd, floor),
      );
    }
  }

  const captions = cues.map((cue): CaptionCue => ({
    s: cue.start,
    e: cue.end,
    t: cue.text,
    ...resolveTranscribedWords(cue.text, cue.start, cue.end, cue.words),
  }));

  return { version: 1, captions };
}
