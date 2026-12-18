import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { defaultObjectStore } from "@/lib/storage/s3ObjectStore";
import { cleanupModeFromEnv } from "./projectCleanup";
import { DOWNLOAD_LINK_SECONDS, projectLifecycle } from "./projectMediaRules";
import type { ProjectStorageResponse } from "./projectStorageInfo";

export async function loadProjectStorageInfo(ownerId: string, now = new Date()): Promise<ProjectStorageResponse> {
  const store = defaultObjectStore();
  const autoDelete = cleanupModeFromEnv() === "on";
  // Nothing to show without a bucket (no thumbnails) or automatic deletion (no warnings).
  if (!store && !autoDelete) return { enabled: false, autoDelete: false, projects: {} };
  const { data, error } = await createAdminClient()
    .from("project_storage")
    .select("project_id,last_opened_at,thumb_key")
    .eq("owner_id", ownerId)
    .limit(200);
  if (error || !data) throw new Error("STORAGE_INFO_FAILED");
  const projects: ProjectStorageResponse["projects"] = {};
  for (const row of data as { project_id: string; last_opened_at: string; thumb_key: string | null }[]) {
    const life = projectLifecycle(row.last_opened_at, now);
    projects[row.project_id] = {
      daysLeft: life.daysLeft,
      // The warning only shows once automatic deletion is really switched on.
      warning: autoDelete && life.state !== "active",
      thumbnailUrl: store && row.thumb_key ? await store.signDownload(row.thumb_key, DOWNLOAD_LINK_SECONDS) : null,
    };
  }
  return { enabled: store !== null, autoDelete, projects };
}
