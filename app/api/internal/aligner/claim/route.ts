import "server-only";

import { randomBytes } from "node:crypto";

import { createAdminClient } from "@/lib/supabase/admin";
import { reportServer } from "@/lib/monitoring/server";

import { alignerConfig, type AlignerConfig } from "@/lib/aligner/config";
import { hashAttemptToken } from "@/lib/aligner/enqueue";
import { alignerJson, readAlignerBody, stringField } from "@/lib/aligner/http";

type Rpc = (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: unknown }>;

type CreateSignedUrl = (
  path: string,
  expiresIn: number,
) => Promise<{ url: string | null; error: unknown }>;

export type ClaimDependencies = Readonly<{
  config?: () => AlignerConfig | null;
  rpc?: Rpc;
  createSignedUrl?: CreateSignedUrl;
  token?: () => string;
  report?: (source: string, input: Record<string, unknown>) => Promise<void>;
}>;

const AUDIO_BUCKET = "transcription-audio";
const SIGNED_URL_SECONDS = 900;
const MAX_AUDIO_BYTES = 52_428_800;

function productionRpc(): Rpc {
  return async (name, args) => {
    const admin = createAdminClient();
    return admin.rpc(name, args);
  };
}

function productionSignedUrl(): CreateSignedUrl {
  return async (path, expiresIn) => {
    const admin = createAdminClient();
    const { data, error } = await admin.storage
      .from(AUDIO_BUCKET)
      .createSignedUrl(path, expiresIn);
    return { url: data?.signedUrl ?? null, error };
  };
}

export function createClaimPost(dependencies: ClaimDependencies = {}) {
  const config = dependencies.config ?? alignerConfig;
  const rpc = dependencies.rpc ?? productionRpc();
  const createSignedUrl = dependencies.createSignedUrl ?? productionSignedUrl();
  const tokenFactory = dependencies.token ?? (() => randomBytes(32).toString("base64url"));
  const report = dependencies.report ?? reportServer;
  const reportCategory = (category: string, input: Record<string, unknown>) =>
    report(category as Parameters<typeof reportServer>[0], input);

  return async (request: Request): Promise<Response> => {
    const current = config();
    if (!current) return alignerJson({ errorCode: "ALIGNER_DISABLED" }, 503);
    const body = await readAlignerBody(request, current.sharedSecret);
    if (!body.ok) return body.response;

    const workerId = stringField(body.json, "workerId");
    const model = stringField(body.json, "model");
    if (!workerId || !model) {
      return alignerJson({ errorCode: "INVALID_REQUEST" }, 422);
    }

    const attemptToken = tokenFactory();
    const tokenHash = hashAttemptToken(attemptToken);
    let result: { data: unknown; error: unknown };
    try {
      result = await rpc("claim_alignment_job", {
        p_worker_id: workerId,
        p_model: model,
        p_token_hash: tokenHash,
        p_lease_seconds: current.leaseSeconds,
      });
    } catch {
      void reportCategory("aligner_claim_rejected", { code: "CLAIM_RPC_FAILED" });
      return alignerJson({ errorCode: "CLAIM_FAILED" }, 500);
    }
    if (result.error) {
      void reportCategory("aligner_claim_rejected", { code: "CLAIM_RPC_FAILED" });
      return alignerJson({ errorCode: "CLAIM_FAILED" }, 500);
    }

    const row = Array.isArray(result.data) ? result.data[0] : result.data;
    if (!row || typeof row !== "object") {
      return alignerJson({ job: null }, 200);
    }
    const record = row as Record<string, unknown>;
    if (record.outcome_code !== "CLAIMED") {
      return alignerJson({ job: null }, 200);
    }

    const jobId = typeof record.job_id === "string" ? record.job_id : null;
    const transcriptionJobId =
      typeof record.transcription_job_id === "string" ? record.transcription_job_id : null;
    const ownerId = typeof record.owner_id === "string" ? record.owner_id : null;
    const projectId = typeof record.project_id === "string" ? record.project_id : null;
    const audioPath = typeof record.audio_path === "string" ? record.audio_path : null;
    const duration = typeof record.audio_duration_seconds === "number"
      ? record.audio_duration_seconds
      : null;
    const words = Array.isArray(record.word_snapshot) ? record.word_snapshot : null;
    if (
      !jobId ||
      !transcriptionJobId ||
      !ownerId ||
      !projectId ||
      !audioPath ||
      !duration ||
      duration <= 0 ||
      !words
    ) {
      return alignerJson({ errorCode: "CLAIM_FAILED" }, 500);
    }

    let signed: { url: string | null; error: unknown };
    try {
      signed = await createSignedUrl(audioPath, SIGNED_URL_SECONDS);
    } catch {
      signed = { url: null, error: true };
    }
    if (!signed.url || signed.error) {
      try {
        await rpc("fail_alignment_job", {
          p_job_id: jobId,
          p_token_hash: tokenHash,
          p_code: "internal",
          p_message: "signed audio URL unavailable",
        });
      } catch {
        /* The lease expiry is the durable fallback. */
      }
      void reportCategory("aligner_claim_rejected", { code: "SIGNED_URL_FAILED" });
      return alignerJson({ errorCode: "AUDIO_UNAVAILABLE" }, 503);
    }

    return alignerJson({
      job: {
        jobId,
        attemptToken,
        leaseSeconds: typeof record.lease_seconds === "number"
          ? record.lease_seconds
          : current.leaseSeconds,
        language: "sin",
        audio: {
          url: signed.url,
          durationSeconds: duration,
          sampleRate: 16_000,
          channels: 1,
          maxBytes: MAX_AUDIO_BYTES,
        },
        words,
      },
    }, 200);
  };
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const POST = createClaimPost();
