import type { User } from "@supabase/supabase-js";

import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { createAdminClient } from "@/lib/supabase/admin";
import { NO_STORE_HEADERS } from "@/lib/transcription/jobApi";
import {
  SAFE_JOB_STATUS_COLUMNS,
  toSafeJobStatus,
  type SafeJobStatusRow,
} from "@/lib/transcription/jobStatus";

type VerifyUser = () => Promise<User>;
type ProjectRouteContext = Readonly<{
  params: Promise<{ projectId: string }>;
}>;
type LoadOwnedProject = (
  userId: string,
  projectId: string,
) => Promise<{ data: { id: string } | null; error: unknown | null }>;
type LoadLatestJob = (
  userId: string,
  projectId: string,
) => Promise<{ data: SafeJobStatusRow | null; error: unknown | null }>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function loadOwnedProjectFromSupabase(userId: string, projectId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("owner_id", userId)
    .maybeSingle();
  return { data: data as { id: string } | null, error };
}

async function loadLatestJobFromSupabase(userId: string, projectId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("transcription_jobs")
    .select(SAFE_JOB_STATUS_COLUMNS)
    .eq("project_id", projectId)
    .eq("owner_id", userId)
    .order("requested_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return { data: data as SafeJobStatusRow | null, error };
}

export function createLatestProjectJobGet(options?: {
  verify?: VerifyUser;
  loadOwnedProject?: LoadOwnedProject;
  loadLatestJob?: LoadLatestJob;
  now?: () => number;
}) {
  const loadOwnedProject = options?.loadOwnedProject ?? loadOwnedProjectFromSupabase;
  const loadLatestJob = options?.loadLatestJob ?? loadLatestJobFromSupabase;
  const now = options?.now ?? Date.now;

  return withVerifiedUser<ProjectRouteContext>(async (_request, user, context) => {
    const projectId = context ? (await context.params).projectId : null;
    if (!projectId || !UUID_PATTERN.test(projectId)) {
      return Response.json(
        { error: "Project not found", errorCode: "PROJECT_NOT_FOUND" },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const project = await loadOwnedProject(user.id, projectId).catch(() => ({
      data: null,
      error: true,
    }));
    if (project.error) {
      return Response.json(
        { error: "Unable to load transcription status", errorCode: "STATUS_READ_FAILED" },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }
    if (!project.data) {
      return Response.json(
        { error: "Project not found", errorCode: "PROJECT_NOT_FOUND" },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const latest = await loadLatestJob(user.id, projectId).catch(() => ({
      data: null,
      error: true,
    }));
    if (latest.error) {
      return Response.json(
        { error: "Unable to load transcription status", errorCode: "STATUS_READ_FAILED" },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }
    return Response.json(
      { job: latest.data ? toSafeJobStatus(latest.data, now()) : null },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }, options?.verify);
}

export const GET = createLatestProjectJobGet();
