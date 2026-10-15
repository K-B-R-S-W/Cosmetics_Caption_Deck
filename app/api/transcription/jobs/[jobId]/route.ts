import type { User } from "@supabase/supabase-js";

import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  NO_STORE_HEADERS,
  readJobId,
  type JobRouteContext,
} from "@/lib/transcription/jobApi";

type VerifyUser = () => Promise<User>;
type JobStatusRow = Record<string, unknown>;
type LoadStatus = (
  userId: string,
  jobId: string,
) => Promise<{ data: JobStatusRow | null; error: unknown | null }>;

const SAFE_JOB_COLUMNS = [
  "id", "project_id", "status", "model", "attempt_count", "error_code",
  "requested_at", "uploaded_at", "started_at", "completed_at", "expires_at",
  "retry_available_until", "result_document", "result_metadata", "cleanup_pending",
].join(",");

async function loadStatusFromSupabase(userId: string, jobId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("transcription_jobs")
    .select(SAFE_JOB_COLUMNS)
    .eq("id", jobId)
    .eq("owner_id", userId)
    .maybeSingle();
  return { data: data as JobStatusRow | null, error };
}

export function createJobStatusGet(options?: {
  verify?: VerifyUser;
  loadStatus?: LoadStatus;
}) {
  const loadStatus = options?.loadStatus ?? loadStatusFromSupabase;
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
    return Response.json({ job: data }, { status: 200, headers: NO_STORE_HEADERS });
  }, options?.verify);
}

export const GET = createJobStatusGet();
