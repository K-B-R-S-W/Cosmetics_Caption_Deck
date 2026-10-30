import type { User } from "@supabase/supabase-js";

import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { createAdminClient } from "@/lib/supabase/admin";
import { ownKeyEnabled } from "@/lib/providerKeys/config";
import {
  NO_STORE_HEADERS,
  readJobId,
  type JobRouteContext,
} from "@/lib/transcription/jobApi";
import {
  SAFE_JOB_STATUS_COLUMNS,
  toSafeJobStatus,
  type SafeJobStatusRow,
} from "@/lib/transcription/jobStatus";

type VerifyUser = () => Promise<User>;
type LoadStatus = (
  userId: string,
  jobId: string,
) => Promise<{ data: SafeJobStatusRow | null; error: unknown | null }>;

function isStatusRecord(row: unknown): row is SafeJobStatusRow {
  return typeof row === "object" && row !== null && !Array.isArray(row);
}
function isJobStatusWithKeyMode(row: unknown): row is SafeJobStatusRow & { status: string; key_mode?: "own" | "shared" } {
  return isStatusRecord(row) && typeof row.status === "string"
    && (!Object.hasOwn(row, "key_mode") || row.key_mode === "own" || row.key_mode === "shared");
}

async function loadStatusFromSupabase(userId: string, jobId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("transcription_jobs")
    .select(ownKeyEnabled() ? `${SAFE_JOB_STATUS_COLUMNS},key_mode` : SAFE_JOB_STATUS_COLUMNS)
    .eq("id", jobId)
    .eq("owner_id", userId)
    .maybeSingle();
  const row: unknown = data;
  if (!error && isJobStatusWithKeyMode(row) && row.key_mode === "own" && ["failed", "timed_out"].includes(row.status)) {
    const { data: key } = await admin.from("provider_keys").select("status").eq("user_id", userId).eq("provider", "gemini").maybeSingle();
    return { data: { ...row, error_code: key?.status === "rejected" ? "OWN_KEY_REJECTED" : "OWN_KEY_FAILED" }, error };
  }
  return { data: isStatusRecord(row) ? row : null, error };
}

export function createJobStatusGet(options?: {
  verify?: VerifyUser;
  loadStatus?: LoadStatus;
  now?: () => number;
}) {
  const loadStatus = options?.loadStatus ?? loadStatusFromSupabase;
  const now = options?.now ?? Date.now;
  return withVerifiedUser<JobRouteContext>(async (_request, user, context) => {
    const jobId = await readJobId(context);
    if (!jobId) {
      return Response.json(
        { error: "Job not found", errorCode: "JOB_NOT_FOUND" },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }
    let loaded: Awaited<ReturnType<LoadStatus>>;
    try {
      loaded = await loadStatus(user.id, jobId);
    } catch {
      loaded = { data: null, error: true };
    }
    const { data, error } = loaded;
    if (error) {
      console.error("[transcription-status] database read failed", {
        errorCode: "STATUS_READ_FAILED",
      });
      return Response.json(
        { error: "Unable to load transcription status", errorCode: "STATUS_READ_FAILED" },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }
    if (!data) {
      return Response.json(
        { error: "Job not found", errorCode: "JOB_NOT_FOUND" },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }
    return Response.json(
      { job: toSafeJobStatus(data, now()) },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }, options?.verify);
}

export const GET = createJobStatusGet();
