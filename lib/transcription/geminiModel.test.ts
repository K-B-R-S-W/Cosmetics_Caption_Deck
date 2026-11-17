import { describe, expect, it } from "vitest";

import {
  ALLOWED_GEMINI_MODELS,
  DEFAULT_FALLBACK_MODEL,
  DEFAULT_GEMINI_MODEL,
  GEMINI_HYDROGEN_ATTEMPT_MS,
  GEMINI_MODEL_PROFILES,
  GEMINI_PRO_ATTEMPT_MS,
  geminiModelProfile,
  normalizeGeminiModel,
  selectFallbackModel,
  selectGeminiModel,
} from "./geminiModel";

describe("Gemini model selection", () => {
  it("defaults to Hydrogen when unset", () => {
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-4-hydrogen");
    expect(selectGeminiModel(undefined)).toBe(DEFAULT_GEMINI_MODEL);
  });

  it("allows exactly Hydrogen and 3.1 Pro", () => {
    expect(ALLOWED_GEMINI_MODELS).toEqual([
      "gemini-4-hydrogen",
      "gemini-3.1-pro-preview",
    ]);
    for (const model of ALLOWED_GEMINI_MODELS) {
      expect(selectGeminiModel(model)).toBe(model);
    }
    for (const removed of [
      "gemini-3.5-flash",
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
    ]) {
      expect(selectGeminiModel(removed)).toBe(DEFAULT_GEMINI_MODEL);
    }
  });

  it("publishes Hydrogen MEDIUM and 3.1 Pro LOW profiles", () => {
    expect(GEMINI_MODEL_PROFILES["gemini-4-hydrogen"]).toEqual({
      thinkingLevel: "MEDIUM",
      maxOutputTokens: 65_536,
      attemptMs: GEMINI_HYDROGEN_ATTEMPT_MS,
    });
    expect(GEMINI_MODEL_PROFILES["gemini-3.1-pro-preview"]).toEqual({
      thinkingLevel: "LOW",
      maxOutputTokens: 32_768,
      attemptMs: GEMINI_PRO_ATTEMPT_MS,
    });
    expect(GEMINI_HYDROGEN_ATTEMPT_MS).toBe(160_000);
    expect(GEMINI_PRO_ATTEMPT_MS).toBe(100_000);
    expect(geminiModelProfile("gemini-3.5-flash")).toEqual(
      GEMINI_MODEL_PROFILES[DEFAULT_GEMINI_MODEL],
    );
  });

  it("uses 3.1 Pro as the default fallback", () => {
    expect(DEFAULT_FALLBACK_MODEL).toBe("gemini-3.1-pro-preview");
    expect(selectFallbackModel(undefined)).toBe(DEFAULT_FALLBACK_MODEL);
    expect(selectFallbackModel("")).toBe(DEFAULT_FALLBACK_MODEL);
    expect(selectFallbackModel("gemini-4-hydrogen")).toBe("gemini-4-hydrogen");
    expect(selectFallbackModel("unknown")).toBe(DEFAULT_FALLBACK_MODEL);
    expect(selectFallbackModel("gemini-3.5-flash")).toBe(DEFAULT_FALLBACK_MODEL);
  });

  it.each(["off", " OFF ", "Off"])("disables the fallback with %s", (value) => {
    expect(selectFallbackModel(value)).toBeNull();
  });

  it("normalizes legacy and unknown claimed models to Hydrogen", () => {
    for (const value of [
      "gemini-3.5-flash",
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
      "gemini-unapproved-model",
      "",
      null,
      undefined,
      42,
    ]) {
      expect(normalizeGeminiModel(value)).toBe(DEFAULT_GEMINI_MODEL);
    }
    expect(normalizeGeminiModel("gemini-3.1-pro-preview")).toBe(
      "gemini-3.1-pro-preview",
    );
  });
});
