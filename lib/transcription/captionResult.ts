export type CaptionCue = Readonly<{
  s: number;
  e: number;
  t: string;
}>;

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
const WAV_HEADER_MINIMUM = 44;

export class TranscriptionValidationError extends Error {
  constructor(readonly code: "AUDIO_INVALID" | "RESULT_INVALID") {
    super(code);
    this.name = "TranscriptionValidationError";
  }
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
    throw new TranscriptionValidationError("RESULT_INVALID");
  }
}

export function validateCaptionResult(
  text: string,
  audioDurationSeconds: number,
): ValidatedCaptionResult {
  if (!Number.isFinite(audioDurationSeconds) || audioDurationSeconds <= 0) {
    throw new TranscriptionValidationError("RESULT_INVALID");
  }

  const parsed = unwrapJson(text);
  const candidate = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { captions?: unknown }).captions)
      ? (parsed as { captions: unknown[] }).captions
      : null;

  if (!candidate || candidate.length === 0 || candidate.length > MAX_CAPTIONS) {
    throw new TranscriptionValidationError("RESULT_INVALID");
  }

  let previousEnd = 0;
  const captions = candidate.map((item): CaptionCue => {
    if (!item || typeof item !== "object") {
      throw new TranscriptionValidationError("RESULT_INVALID");
    }
    const record = item as Record<string, unknown>;
    const start = record.start ?? record.s;
    const end = record.end ?? record.e;
    const rawText = record.text ?? record.t;
    const captionText = typeof rawText === "string" ? rawText.trim() : "";
    if (
      typeof start !== "number" ||
      typeof end !== "number" ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start < previousEnd ||
      end - start < MIN_CUE_SECONDS ||
      end > audioDurationSeconds + 0.25 ||
      captionText.length === 0 ||
      captionText.length > MAX_CAPTION_TEXT_LENGTH
    ) {
      throw new TranscriptionValidationError("RESULT_INVALID");
    }
    previousEnd = end;
    return { s: start, e: end, t: captionText };
  });

  return { version: 1, captions };
}

