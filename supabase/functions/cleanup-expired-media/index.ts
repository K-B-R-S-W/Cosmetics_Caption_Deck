import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  CLEANUP_ERROR_CODES,
  processCleanupBatch,
  type CleanupWorkItem,
} from "./cleanup.ts";

interface RpcError {
  code?: string;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  if (aBytes.byteLength !== bBytes.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.byteLength; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function isMissingRetryRpc(error: RpcError | null): boolean {
  return error?.code === "PGRST202" || error?.code === "42883";
}

function mapLegacyWork(rows: unknown): CleanupWorkItem[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const record = row as Record<string, unknown>;
    if (
      typeof record.cleaned_job_id !== "string" ||
      typeof record.audio_path_to_delete !== "string"
    ) {
      return [];
    }
    return [{
      jobId: record.cleaned_job_id,
      objectPath: record.audio_path_to_delete,
    }];
  });
}

function mapClaimedWork(rows: unknown): CleanupWorkItem[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const record = row as Record<string, unknown>;
    if (
      typeof record.cleanup_job_id !== "string" ||
      typeof record.audio_path_to_delete !== "string" ||
      typeof record.claim_token !== "string"
    ) {
      return [];
    }
    return [{
      jobId: record.cleanup_job_id,
      objectPath: record.audio_path_to_delete,
      claimToken: record.claim_token,
    }];
  });
}

Deno.serve(async (req: Request) => {
  const expectedSecret = Deno.env.get("CLEANUP_SECRET");
  if (!expectedSecret) {
    return jsonResponse({ error: "CLEANUP_CONFIGURATION_MISSING" }, 500);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !constantTimeEqual(authHeader, `Bearer ${expectedSecret}`)) {
    return jsonResponse({ error: "UNAUTHORIZED" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "CLEANUP_CONFIGURATION_MISSING" }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);

  try {
    // Always call the legacy-compatible RPC first. On the retry schema this
    // performs only the active-to-expired transition and enqueues deletion.
    const { data: expiredJobs, error: expireError } = await supabase.rpc(
      "cleanup_expired_jobs",
      { p_batch_size: 50 },
    );
    if (expireError) throw new Error("EXPIRE_RPC_FAILED");

    const { data: claimedJobs, error: claimError } = await supabase.rpc(
      "claim_pending_storage_cleanup",
      { p_batch_size: 50, p_claim_seconds: 300 },
    );

    const legacyMode = isMissingRetryRpc(claimError);
    if (claimError && !legacyMode) throw new Error("CLAIM_RPC_FAILED");

    const workItems = legacyMode
      ? mapLegacyWork(expiredJobs)
      : mapClaimedWork(claimedJobs);

    const result = await processCleanupBatch(workItems, {
      deleteObject: async (objectPath) => {
        try {
          const { error } = await supabase.storage
            .from("transcription-audio")
            .remove([objectPath]);
          return error
            ? { success: false, errorCode: CLEANUP_ERROR_CODES.deleteFailed }
            : { success: true };
        } catch {
          return {
            success: false,
            errorCode: CLEANUP_ERROR_CODES.deleteException,
          };
        }
      },
      markSucceeded: async (item) => {
        if (!item.claimToken) return true;
        const { data, error } = await supabase.rpc(
          "mark_storage_cleanup_succeeded",
          { p_job_id: item.jobId, p_claim_token: item.claimToken },
        );
        return !error && data === true;
      },
      markFailed: async (item, errorCode) => {
        if (!item.claimToken) return true;
        const { data, error } = await supabase.rpc(
          "mark_storage_cleanup_failed",
          {
            p_job_id: item.jobId,
            p_claim_token: item.claimToken,
            p_error_code: errorCode,
          },
        );
        return !error && data === true;
      },
    });

    const runFailed = result.pending > 0 || result.stateUpdateFailures > 0;
    await supabase.from("cleanup_run_history").insert({
      job_type: "edge_storage_cleanup",
      status: runFailed ? "failed" : "completed",
      items_processed: result.deleted,
      error_details: runFailed
        ? {
            error: "STORAGE_CLEANUP_PARTIAL_FAILURE",
            pending: result.pending,
            state_update_failures: result.stateUpdateFailures,
            error_codes: result.errorCodes,
          }
        : null,
    });

    return jsonResponse({
      success: !runFailed,
      mode: legacyMode ? "legacy" : "retryable",
      jobs_expired: Array.isArray(expiredJobs) ? expiredJobs.length : 0,
      jobs_claimed: result.claimed,
      items_processed: result.deleted,
      items_pending: result.pending,
      state_update_failures: result.stateUpdateFailures,
      error_codes: result.errorCodes,
    }, 200);
  } catch {
    await supabase.from("cleanup_run_history").insert({
      job_type: "edge_storage_cleanup",
      status: "failed",
      items_processed: 0,
      error_details: { error: "STORAGE_CLEANUP_RUN_FAILED" },
    });
    return jsonResponse({ error: "STORAGE_CLEANUP_RUN_FAILED" }, 500);
  }
});
