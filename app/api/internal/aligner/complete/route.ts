import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { reportServer } from "@/lib/monitoring/server";

import { alignerConfig, type AlignerConfig } from "@/lib/aligner/config";
import { hashAttemptToken } from "@/lib/aligner/enqueue";
import { alignerJson, readAlignerBody, stringField } from "@/lib/aligner/http";
import type { AlignedWordResult } from "@/lib/aligner/status";
import type { AlignmentWordSnapshot } from "@/lib/aligner/snapshot";

type Rpc = (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: unknown }>;

export type CompleteDependencies = Readonly<{
  config?: () => AlignerConfig | null;
  rpc?: Rpc;
  report?: (source: string, input: Record<string, unknown>) => Promise<void>;
}>;

function productionRpc(): Rpc {
  return async (name, args) => {
    const admin = createAdminClient();
    return admin.rpc(name, args);
  };
}

export function validateAlignmentWords(
  value: unknown,
  snapshot: readonly AlignmentWordSnapshot[],
  duration: number,
): AlignedWordResult[] | null {
  if (!Array.isArray(value) || value.length !== snapshot.length) return null;
  const words: AlignedWordResult[] = [];
  let previousStart = -Infinity;
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index];
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const record = item as Record<string, unknown>;
    if (record.id !== snapshot[index].id) return null;
    if (
      typeof record.start !== "number" ||
      typeof record.end !== "number" ||
      !Number.isFinite(record.start) ||
      !Number.isFinite(record.end)
    ) {
      return null;
    }
    let start = record.start;
    let end = record.end;
    if (start < 0 || start > duration + 0.05) return null;
    if (start > duration) start = duration;
    if (end < start) return null;
    if (end > duration) end = duration;
    if (end < start) return null;
    if (start < previousStart) return null;
    previousStart = start;
    words.push({ id: snapshot[index].id, start, end });
  }
  return words;
}

function snapshotOf(value: unknown): AlignmentWordSnapshot[] | null {
  if (!Array.isArray(value)) return null;
  const words: AlignmentWordSnapshot[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== "string" || typeof record.text !== "string") return null;
    words.push({ id: record.id, text: record.text });
  }
  return words;
}

export function createCompletePost(dependencies: CompleteDependencies = {}) {
  const config = dependencies.config ?? alignerConfig;
  const rpc = dependencies.rpc ?? productionRpc();
  const report = dependencies.report ?? reportServer;
  const reportCategory = (category: string, input: Record<string, unknown>) =>
    report(category as Parameters<typeof reportServer>[0], input);

  return async (request: Request): Promise<Response> => {
    const current = config();
    if (!current) return alignerJson({ errorCode: "ALIGNER_DISABLED" }, 503);
    const body = await readAlignerBody(request, current.sharedSecret);
    if (!body.ok) return body.response;

    const jobId = stringField(body.json, "jobId");
    const attemptToken = stringField(body.json, "attemptToken");
    if (!jobId || !attemptToken) {
      return alignerJson({ errorCode: "INVALID_REQUEST" }, 422);
    }
    const tokenHash = hashAttemptToken(attemptToken);

    let contextResult: { data: unknown; error: unknown };
    try {
      contextResult = await rpc("get_alignment_job_context", { p_job_id: jobId });
    } catch {
      return alignerJson({ errorCode: "COMPLETE_FAILED" }, 500);
    }
    if (contextResult.error) {
      return alignerJson({ errorCode: "COMPLETE_FAILED" }, 500);
    }
    const contextRow = Array.isArray(contextResult.data)
      ? contextResult.data[0]
      : contextResult.data;
    if (!contextRow || typeof contextRow !== "object") {
      return alignerJson({ errorCode: "STALE_ATTEMPT" }, 409);
    }
    const context = contextRow as Record<string, unknown>;
    if (context.outcome_code !== "FOUND") {
      return alignerJson({ errorCode: "STALE_ATTEMPT" }, 409);
    }
    if (context.status !== "claimed" && context.status !== "completed") {
      return alignerJson({ errorCode: "STALE_ATTEMPT" }, 409);
    }
    const snapshot = snapshotOf(context.word_snapshot);
    const duration = typeof context.audio_duration_seconds === "number"
      ? context.audio_duration_seconds
      : NaN;
    if (!snapshot || !Number.isFinite(duration) || duration <= 0) {
      return alignerJson({ errorCode: "COMPLETE_FAILED" }, 500);
    }

    const words = validateAlignmentWords(body.json.words, snapshot, duration);
    if (!words) {
      try {
        await rpc("fail_alignment_job", {
          p_job_id: jobId,
          p_token_hash: tokenHash,
          p_code: "validation_failed",
          p_message: "alignment result failed validation",
        });
      } catch {
        /* The lease/deadline remains the fallback. */
      }
      void reportCategory("aligner_validation_failed", {
        code: "ALIGNMENT_RESULT_INVALID",
        wordCount: Array.isArray(body.json.words) ? body.json.words.length : 0,
        expectedCount: snapshot.length,
      });
      return alignerJson({ errorCode: "ALIGNMENT_RESULT_INVALID" }, 422);
    }

    let result: { data: unknown; error: unknown };
    try {
      result = await rpc("complete_alignment_job", {
        p_job_id: jobId,
        p_token_hash: tokenHash,
        p_result_words: words,
        p_metrics: body.json.metrics && typeof body.json.metrics === "object"
          ? body.json.metrics
          : {},
      });
    } catch {
      return alignerJson({ errorCode: "COMPLETE_FAILED" }, 500);
    }
    if (result.error) {
      return alignerJson({ errorCode: "COMPLETE_FAILED" }, 500);
    }
    const outcome = typeof result.data === "string" ? result.data : "";
    if (outcome === "COMPLETED") {
      return alignerJson({ ok: true }, 200);
    }
    if (outcome === "GONE") {
      void reportCategory("aligner_complete_fenced", { code: "PROJECT_GONE" });
      return alignerJson({ errorCode: "JOB_GONE" }, 410);
    }
    if (outcome === "INVALID") {
      return alignerJson({ errorCode: "ALIGNMENT_RESULT_INVALID" }, 422);
    }
    if (outcome === "STALE") {
      void reportCategory("aligner_complete_fenced", { code: "STALE_ATTEMPT" });
      return alignerJson({ errorCode: "STALE_ATTEMPT" }, 409);
    }
    return alignerJson({ errorCode: "STALE_ATTEMPT" }, 409);
  };
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const POST = createCompletePost();
