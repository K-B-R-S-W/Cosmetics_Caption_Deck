import { describe, expect, it } from "vitest";

import {
  TranscriptionValidationError,
  validateCaptionResult,
  validatePcmWav,
} from "./captionResult";

function pcmWav(seconds = 1): ArrayBuffer {
  const dataLength = 16_000 * 2 * seconds;
  const buffer = new ArrayBuffer(44 + dataLength);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const ascii = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      bytes[offset + index] = value.charCodeAt(index);
    }
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16_000, true);
  view.setUint32(28, 32_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, dataLength, true);
  return buffer;
}

function captionValidationError(
  text: string,
  duration: number,
): TranscriptionValidationError {
  try {
    validateCaptionResult(text, duration);
  } catch (error) {
    expect(error).toBeInstanceOf(TranscriptionValidationError);
    return error as TranscriptionValidationError;
  }
  throw new Error("Expected caption validation to fail.");
}

describe("validatePcmWav", () => {
  it("accepts exact 16 kHz mono 16-bit PCM and derives duration", () => {
    const buffer = pcmWav(2);
    expect(validatePcmWav(buffer, buffer.byteLength)).toMatchObject({
      durationSeconds: 2,
      sampleRate: 16_000,
      channels: 1,
      bitsPerSample: 16,
    });
  });

  it("rejects size mismatches and non-PCM format metadata", () => {
    const buffer = pcmWav();
    expect(() => validatePcmWav(buffer, buffer.byteLength - 1)).toThrow(
      TranscriptionValidationError,
    );
    new DataView(buffer).setUint16(20, 3, true);
    expect(() => validatePcmWav(buffer, buffer.byteLength)).toThrow(
      TranscriptionValidationError,
    );
  });
});

describe("validateCaptionResult", () => {
  it("accepts valid input unchanged while normalizing provider keys", () => {
    const input = '[{"s":0,"e":0.6,"t":"Hello"}]';
    expect(validateCaptionResult(input, 1)).toEqual({
      version: 1,
      captions: [{ s: 0, e: 0.6, t: "Hello", timingSource: "estimated", words: [{ text: "Hello", start: 0, end: 0.6 }] }],
    });
  });

  it("continues to accept and normalize a single JSON fence", () => {
    expect(validateCaptionResult(
      '```json\n[{"start":0,"end":0.6,"text":" Hello "}]\n```',
      1,
    )).toEqual({ version: 1, captions: [{ s: 0, e: 0.6, t: "Hello", timingSource: "estimated", words: [{ text: "Hello", start: 0, end: 0.6 }] }] });
  });

  const cases: Array<{
    reason: string;
    text: string;
    duration: number;
    cueIndex?: number;
    cueCount?: number;
  }> = [
    { reason: "AUDIO_DURATION_INVALID", text: "[]", duration: 0 },
    { reason: "JSON_PARSE", text: "not json", duration: 1 },
    { reason: "NOT_ARRAY", text: "{}", duration: 1 },
    { reason: "EMPTY_CUES", text: "[]", duration: 1, cueCount: 0 },
    {
      reason: "TOO_MANY_CUES",
      text: JSON.stringify(Array.from({ length: 2_001 }, () => null)),
      duration: 1,
      cueCount: 2_001,
    },
    { reason: "CUE_NOT_OBJECT", text: "[null]", duration: 1, cueIndex: 0, cueCount: 1 },
    {
      reason: "TIMESTAMP_TYPE",
      text: '[{"start":"0","end":0.6,"text":"text"}]',
      duration: 1,
      cueIndex: 0,
      cueCount: 1,
    },
    {
      reason: "START_NEGATIVE",
      text: '[{"start":-1,"end":0.6,"text":"text"}]',
      duration: 1,
      cueIndex: 0,
      cueCount: 1,
    },
    {
      reason: "OVERLAP",
      text: '[{"start":0,"end":0.6,"text":"one"},{"start":0.5,"end":1,"text":"two"}]',
      duration: 1,
      cueIndex: 1,
      cueCount: 2,
    },
    {
      reason: "CUE_TOO_SHORT",
      text: '[{"start":0,"end":0.2,"text":"short"}]',
      duration: 1,
      cueIndex: 0,
      cueCount: 1,
    },
    {
      reason: "END_PAST_DURATION",
      text: '[{"start":0,"end":2,"text":"late"}]',
      duration: 1,
      cueIndex: 0,
      cueCount: 1,
    },
    {
      reason: "TEXT_EMPTY",
      text: '[{"start":0,"end":0.6,"text":"  "}]',
      duration: 1,
      cueIndex: 0,
      cueCount: 1,
    },
    {
      reason: "TEXT_TOO_LONG",
      text: JSON.stringify([{ start: 0, end: 0.6, text: "x".repeat(4_001) }]),
      duration: 1,
      cueIndex: 0,
      cueCount: 1,
    },
  ];

  it.each(cases)("reports $reason without result content", (testCase) => {
    let failure: unknown;
    try {
      validateCaptionResult(testCase.text, testCase.duration);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(TranscriptionValidationError);
    expect(failure).toMatchObject({
      code: "RESULT_INVALID",
      reason: testCase.reason,
      ...(testCase.cueIndex === undefined ? {} : { cueIndex: testCase.cueIndex }),
      ...(testCase.cueCount === undefined ? {} : { cueCount: testCase.cueCount }),
    });
  });

  it("reports rounded END_PAST_DURATION timing diagnostics and a full cue summary", () => {
    const error = captionValidationError(JSON.stringify([
      { start: 0, end: 0.34, text: "one" },
      { start: 0.34, end: 1.31, text: "two" },
      { start: 1.31, end: 1.21, text: "three" },
    ]), 1.04);
    expect(error).toMatchObject({
      reason: "END_PAST_DURATION",
      offendingStart: 0.3,
      offendingEnd: 1.3,
      previousEnd: 0.3,
      audioDurationSeconds: 1,
      maxEnd: 1.3,
      endPastDurationCount: 1,
      endsNonDecreasing: false,
    });
  });

  it("reports rounded OVERLAP timing diagnostics", () => {
    const error = captionValidationError(JSON.stringify([
      { start: 0, end: 1.04, text: "one" },
      { start: 0.94, end: 1.54, text: "two" },
    ]), 5.04);
    expect(error).toMatchObject({
      reason: "OVERLAP",
      offendingStart: 0.9,
      offendingEnd: 1.5,
      previousEnd: 1,
      audioDurationSeconds: 5,
      maxEnd: 1.5,
      endPastDurationCount: 0,
      endsNonDecreasing: true,
    });
  });

  it("reports rounded CUE_TOO_SHORT timing diagnostics", () => {
    const error = captionValidationError(
      '[{"start":1.04,"end":1.24,"text":"short"}]',
      5.04,
    );
    expect(error).toMatchObject({
      reason: "CUE_TOO_SHORT",
      offendingStart: 1,
      offendingEnd: 1.2,
      previousEnd: 0,
      audioDurationSeconds: 5,
      maxEnd: 1.2,
      endPastDurationCount: 0,
      endsNonDecreasing: true,
    });
  });
});
