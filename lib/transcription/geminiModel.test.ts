import { describe, expect, it } from "vitest";
import {
  ALLOWED_GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  selectGeminiModel,
} from "./geminiModel";

describe("Gemini model selection", () => {
  it("defaults to Gemini 3.1 Pro Preview when unset", () => {
    expect(selectGeminiModel(undefined)).toBe(DEFAULT_GEMINI_MODEL);
  });

  it.each(ALLOWED_GEMINI_MODELS)("accepts allowlisted model %s", (model) => {
    expect(selectGeminiModel(model)).toBe(model);
  });

  it("falls back for an invalid environment value", () => {
    expect(selectGeminiModel("gemini-unapproved-model")).toBe(
      DEFAULT_GEMINI_MODEL,
    );
  });
});
