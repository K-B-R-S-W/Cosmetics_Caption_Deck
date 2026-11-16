import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { reportServer } from "@/lib/monitoring/server";

import { alignerConfig, type AlignerConfig } from "@/lib/aligner/config";
import { hashAttemptToken } from "@/lib/aligner/enqueue";
import { alignerJson, readAlignerBody, stringField } from "@/lib/aligner/http";

type Rpc = (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: unknown }>;

export type FailDependencies = Readonly<{
  config?: () => AlignerConfig | null;
  rpc?: Rpc;
  report?: (source: string, input: Record<string, unknown>) => Promise<void>;
}>;

const CODES = new Set([
  "audio_download_failed",
  "audio_invalid",
  "too_long",
  "alignment_failed",
  "validation_failed",
  "timeout",
  "oom",
  "internal",
]);

function productionRpc(): Rpc {
  return async (name, args) => {
    const admin = createAdminClient();
    return admin.rpc(name, args);
  };
}

export function createFailPost(dependencies: FailDependencies = {}) {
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
    const code = stringField(body.json, "code");
    const message = typeof body.json.message === "string"
      ? body.json.message.slice(0, 500)
      : "";
    if (!jobId || !attemptToken || !code || !CODES.has(code)) {
      return alignerJson({ errorCode: "INVALID_REQUEST" }, 422);
    }

    let result: { data: unknown; error: unknown };
    try {
      result = await rpc("fail_alignment_job", {
        p_job_id: jobId,
        p_token_hash: hashAttemptToken(attemptToken),
        p_code: code,
        p_message: message,
      });
    } catch {
      return alignerJson({ errorCode: "FAIL_POST_FAILED" }, 500);
    }
    if (result.error) {
      return alignerJson({ errorCode: "FAIL_POST_FAILED" }, 500);
    }
    const outcome = typeof result.data === "string" ? result.data : "";
    if (outcome === "RETRY" || outcome === "FAILED") {
      if (code === "oom") void reportCategory("aligner_oom", { code: "OOM" });
      if (code === "timeout") void reportCategory("aligner_timeout", { code: "TIMEOUT" });
      return alignerJson({ ok: true }, 200);
    }
    if (outcome === "GONE") {
      void reportCategory("aligner_complete_fenced", { code: "PROJECT_GONE" });
      return alignerJson({ errorCode: "JOB_GONE" }, 410);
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
export const POST = createFailPost();
