export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen" as const;
export const DEFAULT_FALLBACK_MODEL = "gemini-3.1-pro-preview" as const;

export const ALLOWED_GEMINI_MODELS = [
  DEFAULT_GEMINI_MODEL,
  DEFAULT_FALLBACK_MODEL,
] as const;

export type AllowedGeminiModel = (typeof ALLOWED_GEMINI_MODELS)[number];
export type GeminiThinkingLevel = "MEDIUM" | "LOW";

/**
 * Starting ceilings from the owner's Colab evidence. They are intentionally
 * named config so they can be tuned after a real 4-minute Preview run.
 */
export const GEMINI_HYDROGEN_ATTEMPT_MS = 160_000;
export const GEMINI_PRO_ATTEMPT_MS = 100_000;

export type GeminiModelProfile = Readonly<{
  thinkingLevel: GeminiThinkingLevel;
  maxOutputTokens: number;
  attemptMs: number;
}>;

export const GEMINI_MODEL_PROFILES: Readonly<
  Record<AllowedGeminiModel, GeminiModelProfile>
> = Object.freeze({
  [DEFAULT_GEMINI_MODEL]: {
    thinkingLevel: "MEDIUM",
    maxOutputTokens: 65_536,
    attemptMs: GEMINI_HYDROGEN_ATTEMPT_MS,
  },
  [DEFAULT_FALLBACK_MODEL]: {
    thinkingLevel: "LOW",
    maxOutputTokens: 32_768,
    attemptMs: GEMINI_PRO_ATTEMPT_MS,
  },
});

export function normalizeGeminiModel(value: unknown): AllowedGeminiModel {
  return typeof value === "string" &&
    ALLOWED_GEMINI_MODELS.includes(value as AllowedGeminiModel)
    ? (value as AllowedGeminiModel)
    : DEFAULT_GEMINI_MODEL;
}

export function selectGeminiModel(
  configuredModel: string | undefined,
): AllowedGeminiModel {
  return normalizeGeminiModel(configuredModel);
}

/**
 * "off" disables the second model. Unknown values use the default fallback.
 * A fallback equal to the primary is disabled by the retry loop.
 */
export function selectFallbackModel(
  configuredModel: string | undefined,
): AllowedGeminiModel | null {
  const value = configuredModel?.trim();
  if (value && value.toLowerCase() === "off") return null;
  if (!value) return DEFAULT_FALLBACK_MODEL;
  return ALLOWED_GEMINI_MODELS.includes(value as AllowedGeminiModel)
    ? (value as AllowedGeminiModel)
    : DEFAULT_FALLBACK_MODEL;
}

export function geminiModelProfile(model: string): GeminiModelProfile {
  return GEMINI_MODEL_PROFILES[normalizeGeminiModel(model)];
}
