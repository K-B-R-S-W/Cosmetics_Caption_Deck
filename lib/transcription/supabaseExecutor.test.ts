import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createAdminClientMock, generateContentMock } = vi.hoisted(() => ({
  createAdminClientMock: vi.fn(),
  generateContentMock: vi.fn(),
}));

vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();
  return {
    ...actual,
    GoogleGenAI: class {
      models = { generateContent: generateContentMock };
    },
  };
});

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: createAdminClientMock,
}));

import { FinishReason, ThinkingLevel, Type } from "@google/genai";

import {
  createSupabaseExecutorDependencies,
  TRANSCRIPTION_MAX_OUTPUT_TOKENS,
} from "./supabaseExecutor";

const originalGeminiKey = process.env.GEMINI_API_KEY;

beforeEach(() => {
  process.env.GEMINI_API_KEY = "test-key";
  createAdminClientMock.mockReturnValue({});
  generateContentMock.mockReset();
});

afterEach(() => {
  if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalGeminiKey;
  vi.clearAllMocks();
});

describe("createSupabaseExecutorDependencies", () => {
  it("requests structured MM:SS JSON and returns the provider finish reason", async () => {
    generateContentMock.mockResolvedValue({
      text: "[]",
      candidates: [{ finishReason: FinishReason.MAX_TOKENS }],
    });
    const dependencies = createSupabaseExecutorDependencies();
    const response = await dependencies.generate({
      model: "gemini-3.1-pro-preview",
      audioBase64: "audio-data",
      prompt: "dynamic prompt",
      signal: new AbortController().signal,
      timeoutMs: 225_000,
    });

    expect(generateContentMock).toHaveBeenCalledWith({
      model: "gemini-3.1-pro-preview",
      contents: [{
        role: "user",
        parts: [
          { text: "dynamic prompt" },
          { inlineData: { mimeType: "audio/wav", data: "audio-data" } },
        ],
      }],
      config: expect.objectContaining({
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        httpOptions: { timeout: 225_000, retryOptions: { attempts: 1 }, fetch: expect.any(Function) },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              start: { type: Type.STRING },
              end: { type: Type.STRING },
              text: { type: Type.STRING },
              words: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { text: { type: Type.STRING }, start: { type: Type.NUMBER }, end: { type: Type.NUMBER } }, required: ["text", "start", "end"] } },
            },
            required: ["start", "end", "text"],
            propertyOrdering: ["start", "end", "text"],
          },
        },
        maxOutputTokens: TRANSCRIPTION_MAX_OUTPUT_TOKENS,
      }),
    });
    expect(TRANSCRIPTION_MAX_OUTPUT_TOKENS).toBe(32_768);
    expect(response).toEqual({
      text: "[]",
      finishReason: FinishReason.MAX_TOKENS,
    });
  });
});
