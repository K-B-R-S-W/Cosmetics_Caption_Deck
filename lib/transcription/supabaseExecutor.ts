import "server-only";

import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

import { createAdminClient } from "@/lib/supabase/admin";

import type { ExecutorDependencies } from "./executor";
import { TRANSCRIPTION_AUDIO_BUCKET } from "./reservation";

export const TRANSCRIPTION_MAX_OUTPUT_TOKENS = 8_192;

const TRANSCRIPTION_RESPONSE_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      start: { type: Type.STRING },
      end: { type: Type.STRING },
      text: { type: Type.STRING },
    },
    required: ["start", "end", "text"],
    propertyOrdering: ["start", "end", "text"],
  },
};

function requireGeminiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("TRANSCRIPTION_EXECUTOR_NOT_CONFIGURED");
  return apiKey;
}

export function createSupabaseExecutorDependencies(): ExecutorDependencies {
  const admin = createAdminClient();
  const ai = new GoogleGenAI({ apiKey: requireGeminiKey() });

  return {
    claim: async ({ mode, userId, jobId, leaseOwner }) => {
      const functionName = mode === "retry"
        ? "retry_transcription_job"
        : "claim_transcription_job";
      const { data, error } = await admin
        .rpc(functionName, {
          p_user_id: userId,
          p_job_id: jobId,
          p_lease_owner: leaseOwner,
        })
        .single();
      return { data, error } as Awaited<ReturnType<ExecutorDependencies["claim"]>>;
    },
    download: async (path, signal) => {
      const { data, error } = await admin.storage
        .from(TRANSCRIPTION_AUDIO_BUCKET)
        .download(path, {}, { signal, cache: "no-store" });
      if (error) throw error;
      if (!data) throw new Error("AUDIO_DOWNLOAD_FAILED");
      return data;
    },
    generate: async ({ model, audioBase64, prompt, signal, timeoutMs }) => {
      const providerTimeout = AbortSignal.timeout(timeoutMs);
      const abortSignal = AbortSignal.any([signal, providerTimeout]);
      const response = await ai.models.generateContent({
        model,
        contents: [{
          role: "user",
          parts: [
            { text: prompt },
            { inlineData: { mimeType: "audio/wav", data: audioBase64 } },
          ],
        }],
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          httpOptions: { timeout: timeoutMs },
          abortSignal,
          responseMimeType: "application/json",
          responseSchema: TRANSCRIPTION_RESPONSE_SCHEMA,
          maxOutputTokens: TRANSCRIPTION_MAX_OUTPUT_TOKENS,
        },
      });
      return {
        text: response.text ?? "",
        finishReason: response.candidates?.[0]?.finishReason,
      };
    },
    complete: async ({ jobId, leaseOwner, result, metadata }) => {
      const { data, error } = await admin.rpc("complete_transcription_job", {
        p_job_id: jobId,
        p_lease_owner: leaseOwner,
        p_result_document: result,
        p_result_metadata: metadata,
      }).single();
      return { data, error } as Awaited<ReturnType<ExecutorDependencies["complete"]>>;
    },
    fail: async ({ jobId, leaseOwner, errorCode }) => {
      const { data, error } = await admin.rpc("fail_transcription_job", {
        p_job_id: jobId,
        p_lease_owner: leaseOwner,
        p_error_code: errorCode,
      }).single();
      return { data, error } as Awaited<ReturnType<ExecutorDependencies["fail"]>>;
    },
    deleteObject: async (path) => {
      const { error } = await admin.storage
        .from(TRANSCRIPTION_AUDIO_BUCKET)
        .remove([path]);
      return { error };
    },
    markCleanupSucceeded: async (jobId, token) => {
      const { data, error } = await admin.rpc("mark_storage_cleanup_succeeded", {
        p_job_id: jobId,
        p_claim_token: token,
      });
      return !error && data === true;
    },
    markCleanupFailed: async (jobId, token) => {
      const { data, error } = await admin.rpc("mark_storage_cleanup_failed", {
        p_job_id: jobId,
        p_claim_token: token,
        p_error_code: "STORAGE_DELETE_FAILED",
      });
      return !error && data === true;
    },
  };
}
