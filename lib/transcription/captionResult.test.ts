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
  it("normalizes provider keys and a single JSON fence", () => {
    expect(
      validateCaptionResult(
        '```json\n[{"start":0,"end":0.6,"text":" Hello "}]\n```',
        1,
      ),
    ).toEqual({ version: 1, captions: [{ s: 0, e: 0.6, t: "Hello" }] });
  });

  it.each([
    ["not json", 1],
    ["[]", 1],
    ['[{"start":0,"end":0.2,"text":"short"}]', 1],
    ['[{"start":0.6,"end":1,"text":"two"},{"start":0,"end":0.5,"text":"one"}]', 1],
    ['[{"start":0,"end":2,"text":"past duration"}]', 1],
  ])("rejects malformed or unsafe captions", (text, duration) => {
    expect(() => validateCaptionResult(text, duration)).toThrow(
      TranscriptionValidationError,
    );
  });
});

