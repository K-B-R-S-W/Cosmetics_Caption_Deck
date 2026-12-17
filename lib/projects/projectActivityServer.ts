import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_JOB_STATUSES, deriveProjectActivity, type ProjectActivityMap } from "./projectActivity";
import { PROJECT_MAX, ProjectError } from "./projectState";

export async function loadProjectActivity(ownerId: string): Promise<ProjectActivityMap> {
  const client = await createClient();
  const [projects, jobs] = await Promise.all([
    // Only the first cue's id leaves the database, never the caption document.
    client
      .from("projects")
      .select("id,first_cue_id:caption_document->cues->0->>id")
      .eq("owner_id", ownerId)
      .limit(PROJECT_MAX),
    createAdminClient()
      .from("transcription_jobs")
      .select("project_id")
      .eq("owner_id", ownerId)
      .in("status", [...ACTIVE_JOB_STATUSES])
      .limit(PROJECT_MAX),
  ]);
  if (projects.error || jobs.error || !projects.data || !jobs.data)
    throw new ProjectError("BACKEND_FAILURE");
  return deriveProjectActivity(
    (projects.data as unknown as Array<{ id: string; first_cue_id: unknown }>).map((row) => ({
      id: row.id,
      firstCueId: row.first_cue_id,
    })),
    (jobs.data as Array<{ project_id: string }>).map((row) => row.project_id),
  );
}
