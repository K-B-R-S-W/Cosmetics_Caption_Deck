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

import { GEMINI_HYDROGEN_ATTEMPT_MS, GEMINI_PRO_ATTEMPT_MS } from "./geminiModel";
import { createSupabaseExecutorDependencies } from "./supabaseExecutor";

const originalGeminiKey = process.env.GEMINI_API_KEY;
const originalFallback = process.env.GEMINI_FALLBACK_MODEL;

beforeEach(() => {
  process.env.GEMINI_API_KEY = "test-key";
  delete process.env.GEMINI_FALLBACK_MODEL;
  createAdminClientMock.mockReturnValue({});
  generateContentMock.mockReset();
});

afterEach(() => {
  if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalGeminiKey;
  if (originalFallback === undefined) delete process.env.GEMINI_FALLBACK_MODEL;
  else process.env.GEMINI_FALLBACK_MODEL = originalFallback;
  vi.clearAllMocks();
});

const schema = {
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
};

function expectedConfig(thinkingLevel: ThinkingLevel, maxOutputTokens: number, timeout: number) {
  return expect.objectContaining({
    thinkingConfig: { thinkingLevel },
    httpOptions: { timeout, retryOptions: { attempts: 1 }, fetch: expect.any(Function) },
    responseMimeType: "application/json",
    responseSchema: schema,
    maxOutputTokens,
  });
}

describe("createSupabaseExecutorDependencies", () => {
  it("requests Hydrogen with MEDIUM, 65,536 tokens and its ceiling", async () => {
    generateContentMock.mockResolvedValue({
      text: "[]",
      candidates: [{ finishReason: FinishReason.MAX_TOKENS }],
    });
    const dependencies = createSupabaseExecutorDependencies();
    const response = await dependencies.generate({
      model: "gemini-4-hydrogen",
      audioBase64: "audio-data",
      prompt: "dynamic prompt",
      signal: new AbortController().signal,
      timeoutMs: GEMINI_HYDROGEN_ATTEMPT_MS,
    });

    expect(generateContentMock).toHaveBeenCalledWith({
      model: "gemini-4-hydrogen",
      contents: [{
        role: "user",
        parts: [
          { text: "dynamic prompt" },
          { inlineData: { mimeType: "audio/wav", data: "audio-data" } },
        ],
      }],
      config: expectedConfig(ThinkingLevel.MEDIUM, 65_536, GEMINI_HYDROGEN_ATTEMPT_MS),
    });
    expect(response).toEqual({
      text: "[]",
      finishReason: FinishReason.MAX_TOKENS,
    });
  });

  it("requests the 3.1 Pro fallback with LOW, 32,768 tokens and its ceiling", async () => {
    generateContentMock.mockResolvedValue({ text: "[]" });
    const dependencies = createSupabaseExecutorDependencies();
    await dependencies.generate({
      model: "gemini-3.1-pro-preview",
      audioBase64: "audio-data",
      prompt: "dynamic prompt",
      signal: new AbortController().signal,
      timeoutMs: GEMINI_PRO_ATTEMPT_MS,
    });
    expect(generateContentMock).toHaveBeenCalledWith(expect.objectContaining({
      model: "gemini-3.1-pro-preview",
      config: expectedConfig(ThinkingLevel.LOW, 32_768, GEMINI_PRO_ATTEMPT_MS),
    }));
  });

  it("defaults the fallback to 3.1 Pro and honors off/override", () => {
    expect(createSupabaseExecutorDependencies().fallbackModel).toBe(
      "gemini-3.1-pro-preview",
    );
    process.env.GEMINI_FALLBACK_MODEL = "off";
    expect(createSupabaseExecutorDependencies().fallbackModel).toBeUndefined();
    process.env.GEMINI_FALLBACK_MODEL = "gemini-4-hydrogen";
    expect(createSupabaseExecutorDependencies().fallbackModel).toBe(
      "gemini-4-hydrogen",
    );
    process.env.GEMINI_FALLBACK_MODEL = "gemini-3.5-flash";
    expect(createSupabaseExecutorDependencies().fallbackModel).toBe(
      "gemini-3.1-pro-preview",
    );
  });
});
