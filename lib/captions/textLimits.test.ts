import { describe, expect, it } from "vitest";

import {
  CAPTION_TEXT_LIMITS,
  measureCaptionText,
  validateCaptionTextLimit,
} from "./textLimits";

describe("caption text limits", () => {
  it("counts Unicode code points separately from grapheme clusters", () => {
    const text = "A\u035c\u035d කො";

    expect(measureCaptionText(text)).toEqual({
      codePoints: 7,
      graphemeClusters: 3,
    });
  });

  it("accepts text at both limits", () => {
    const text = `${"A\u035c".repeat(99)}A\u035c`;

    expect(measureCaptionText(text)).toEqual(CAPTION_TEXT_LIMITS);
    expect(validateCaptionTextLimit(text).valid).toBe(true);
  });

  it("rejects either limit without truncating the caller's text", () => {
    const tooManyCodePoints = `A${"\u035c".repeat(200)}`;
    const tooManyGraphemes = "A".repeat(101);

    expect(validateCaptionTextLimit(tooManyCodePoints).valid).toBe(false);
    expect(validateCaptionTextLimit(tooManyCodePoints).measurement.codePoints).toBe(201);
    expect(validateCaptionTextLimit(tooManyGraphemes).valid).toBe(false);
    expect(tooManyCodePoints).toHaveLength(201);
    expect(tooManyGraphemes).toHaveLength(101);
  });
});
