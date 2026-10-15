export const DEFAULT_GEMINI_MODEL = "gemini-3.1-pro-preview" as const;

export const ALLOWED_GEMINI_MODELS = [
  DEFAULT_GEMINI_MODEL,
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
] as const;

export type AllowedGeminiModel = (typeof ALLOWED_GEMINI_MODELS)[number];

export function selectGeminiModel(
  configuredModel: string | undefined,
): AllowedGeminiModel {
  return ALLOWED_GEMINI_MODELS.includes(
    configuredModel as AllowedGeminiModel,
  )
    ? (configuredModel as AllowedGeminiModel)
    : DEFAULT_GEMINI_MODEL;
}
