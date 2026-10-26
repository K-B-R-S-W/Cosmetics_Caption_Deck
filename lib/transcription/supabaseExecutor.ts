import "server-only";

import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

import { createAdminClient } from "@/lib/supabase/admin";

import type { ExecutorDependencies } from "./executor";
import { TRANSCRIPTION_AUDIO_BUCKET } from "./reservation";
import { extractSafeUpstreamStatus } from "./safeTranscriptionError";

export const TRANSCRIPTION_MAX_OUTPUT_TOKENS = 32_768;

const TRANSCRIPTION_RESPONSE_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      start: { type: Type.STRING },
      end: { type: Type.STRING },
      text: { type: Type.STRING },
      words: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: {
        text: { type: Type.STRING }, start: { type: Type.NUMBER }, end: { type: Type.NUMBER },
      }, required: ["text", "start", "end"] } },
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
    rejectUpload: async (userId, jobId, errorCode) => {
      const { error } = await admin.rpc("reject_transcription_upload", { p_user_id: userId, p_job_id: jobId, p_error_code: errorCode });
      if (error) throw new Error("UPLOAD_REJECTION_FAILED");
    },
    fallbackModel: process.env.GEMINI_FALLBACK_MODEL?.trim() || undefined,
    acquireSlot: async (jobId, leaseOwner) => {
      const { data, error } = await admin.rpc("acquire_transcription_slot", { p_job_id: jobId, p_lease_owner: leaseOwner });
      if (error || !["acquired", "waiting", "cancelled", "lost"].includes(data)) throw new Error("SLOT_CLAIM_FAILED");
      return data;
    },
    releaseSlot: async (jobId, leaseOwner) => {
      const { error } = await admin.rpc("release_transcription_slot", { p_job_id: jobId, p_lease_owner: leaseOwner });
      if (error) throw new Error("SLOT_RELEASE_FAILED");
    },
    progress: async (jobId, leaseOwner, phase, attempt) => {
      const { data, error } = await admin.rpc("set_transcription_progress", { p_job_id: jobId, p_lease_owner: leaseOwner, p_phase: phase, p_attempt: attempt });
      if (error) throw new Error("PROGRESS_FAILED");
      return data === true;
    },
    isCancelled: async (jobId) => {
      const { data, error } = await admin.from("transcription_jobs").select("status").eq("id", jobId).single();
      if (error) throw new Error("STATUS_READ_FAILED");
      return data.status === "cancelled";
    },
    declaredDuration: async (jobId) => {
      const { data, error } = await admin.from("transcription_jobs").select("source_duration_seconds").eq("id", jobId).single();
      if (error) throw new Error("DECLARATION_READ_FAILED");
      return data.source_duration_seconds;
    },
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
      // ApiError retains status but drops response headers. Capture only the
      // retry hint, never the request URL, headers, key, audio or response body.
      let retryAfter: string | null = null;
      const providerFetch: typeof fetch = async (input, init) => {
        const response = await fetch(input, init);
        retryAfter = response.headers.get("retry-after");
        return response;
      };
      const providerTimeout = AbortSignal.timeout(timeoutMs);
      const abortSignal = AbortSignal.any([signal, providerTimeout]);
      try {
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
            httpOptions: { timeout: timeoutMs, retryOptions: { attempts: 1 }, fetch: providerFetch },
            abortSignal,
            responseMimeType: "application/json",
            responseSchema: TRANSCRIPTION_RESPONSE_SCHEMA,
            maxOutputTokens: TRANSCRIPTION_MAX_OUTPUT_TOKENS,
          },
        });
        return {
          text: response.text ?? "",
          finishReason: response.promptFeedback?.blockReason ?? response.candidates?.[0]?.finishReason,
        };
      } catch (error) {
        if (retryAfter) {
          const safe = new Error("PROVIDER_REQUEST_FAILED") as Error & { status?: number; headers: Record<string, string> };
          safe.status = extractSafeUpstreamStatus(error);
          safe.headers = { "retry-after": retryAfter };
          throw safe;
        }
        throw error;
      }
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
