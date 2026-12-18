import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { defaultObjectStore } from "@/lib/storage/s3ObjectStore";
import type { ObjectStore } from "@/lib/storage/objectStore";
import { projectMedia, type ProjectMedia } from "./projectMediaServer";
import { cutoffFor, projectLifecycle, warnCutoffFor } from "./projectMediaRules";

export type CleanupMode = "dry-run" | "on";
export function cleanupModeFromEnv(env: Record<string, string | undefined> = process.env): CleanupMode {
  return env.PROJECT_AUTODELETE?.trim().toLowerCase() === "on" ? "on" : "dry-run";
}

export type CleanupReport = {
  mode: CleanupMode;
  at: string;
  warning: number;
  expired: { projectId: string; outcome: string }[];
  skippedActiveJob: number;
  orphanProjects: number;
  strayObjects: number;
  removedObjects: number;
};

type Admin = ReturnType<typeof createAdminClient>;
export type CleanupDeps = {
  mode: CleanupMode;
  now: () => Date;
  admin: () => Admin;
  store: () => ObjectStore | null;
  media: ProjectMedia;
};
const STRAY_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Daily cleanup. In dry-run mode nothing is deleted anywhere: it only counts what it would do.
 * In "on" mode it starts the normal project deletion for projects idle 14 days (never one with a
 * running job), then removes stored videos that no project refers to any more.
 */
export async function runProjectCleanup(overrides: Partial<CleanupDeps> = {}): Promise<CleanupReport> {
  const d: CleanupDeps = {
    mode: cleanupModeFromEnv(), now: () => new Date(), admin: createAdminClient, store: defaultObjectStore, media: projectMedia,
    ...overrides,
  };
  const now = d.now();
  const live = d.mode === "on";
  const admin = d.admin();
  const report: CleanupReport = {
    mode: d.mode, at: now.toISOString(), warning: 0, expired: [], skippedActiveJob: 0, orphanProjects: 0, strayObjects: 0, removedObjects: 0,
  };

  const idle = await admin.rpc("list_inactive_projects", { p_before: warnCutoffFor(now).toISOString(), p_limit: 500 });
  if (idle.error) throw new Error("CLEANUP_LIST_FAILED");
  for (const p of (idle.data ?? []) as { project_id: string; owner_id: string; last_opened_at: string; has_active_job: boolean }[]) {
    const life = projectLifecycle(p.last_opened_at, now);
    if (life.state === "warning") report.warning += 1;
    if (life.state !== "expired") continue;
    if (p.has_active_job) { report.skippedActiveJob += 1; continue; }
    if (!live) { report.expired.push({ projectId: p.project_id, outcome: "would-delete" }); continue; }
    const result = await admin.rpc("expire_inactive_project", { p_project_id: p.project_id, p_cutoff: cutoffFor(now).toISOString() });
    const outcome = result.error ? "error" : String(result.data);
    report.expired.push({ projectId: p.project_id, outcome });
    if (outcome === "deleting") await d.media.removeMedia(p.owner_id, p.project_id).catch(() => {});
  }

  const store = d.store();
  if (!store) return report;

  const orphans = await admin.rpc("list_orphan_project_storage", { p_limit: 200 });
  if (orphans.error) throw new Error("CLEANUP_ORPHANS_FAILED");
  const orphanRows = (orphans.data ?? []) as { project_id: string; media_key: string | null; thumb_key: string | null }[];
  report.orphanProjects = orphanRows.length;
  if (live) {
    for (const row of orphanRows) {
      for (const key of [row.media_key, row.thumb_key]) {
        if (!key) continue;
        await store.remove(key); report.removedObjects += 1;
      }
      const gone = await admin.from("project_storage").delete().eq("project_id", row.project_id);
      if (gone.error) throw new Error("CLEANUP_ROW_FAILED");
    }
  }

  // Abandoned uploads: objects no row points at, older than a day.
  const listed = await store.list("projects/", 1000);
  const old = listed.filter((o) => now.getTime() - o.lastModified.getTime() > STRAY_AFTER_MS);
  const ids = [...new Set(old.map((o) => o.key.split("/")[2]).filter(Boolean))];
  const rows = ids.length ? await admin.from("project_storage").select("project_id,media_key,thumb_key").in("project_id", ids) : { data: [], error: null };
  if (rows.error) throw new Error("CLEANUP_STRAY_FAILED");
  const referenced = new Set<string>();
  for (const r of (rows.data ?? []) as { media_key: string | null; thumb_key: string | null }[]) {
    if (r.media_key) referenced.add(r.media_key);
    if (r.thumb_key) referenced.add(r.thumb_key);
  }
  for (const object of old) {
    if (referenced.has(object.key)) continue;
    report.strayObjects += 1;
    if (live) { await store.remove(object.key); report.removedObjects += 1; }
  }
  return report;
}
