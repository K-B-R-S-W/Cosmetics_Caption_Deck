import { describe, expect, it, vi } from "vitest";
import { createMemoryObjectStore } from "@/lib/storage/memoryObjectStore";
import { cleanupModeFromEnv, runProjectCleanup } from "./projectCleanup";
import { createFakeAdmin } from "./projectStorageFake";
import { createProjectMedia } from "./projectMediaServer";
import { mediaKey, projectPrefix } from "./projectMediaRules";

const OWNER = "11111111-1111-4111-8111-111111111111";
const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-20T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
const ids = { old: "a0000000-0000-4000-8000-000000000001", warn: "a0000000-0000-4000-8000-000000000002", busy: "a0000000-0000-4000-8000-000000000003", fresh: "a0000000-0000-4000-8000-000000000004" };

function setup(mode: "dry-run" | "on", expireOutcome = "deleting") {
  const store = createMemoryObjectStore(() => now);
  const expire = vi.fn((args: Record<string, unknown>) => ({ data: expireOutcome, error: null, args }));
  const orphanRows: unknown[] = [];
  const admin = createFakeAdmin({
    list_inactive_projects: () => ({
      data: [
        { project_id: ids.old, owner_id: OWNER, last_opened_at: ago(20), has_active_job: false },
        { project_id: ids.busy, owner_id: OWNER, last_opened_at: ago(30), has_active_job: true },
        { project_id: ids.warn, owner_id: OWNER, last_opened_at: ago(12), has_active_job: false },
      ],
      error: null,
    }),
    expire_inactive_project: (args) => expire(args),
    list_orphan_project_storage: () => ({ data: orphanRows, error: null }),
  });
  const media = createProjectMedia({ admin: () => admin.client, store: () => store, now: () => now });
  const run = () => runProjectCleanup({ mode, now: () => now, admin: () => admin.client, store: () => store, media });
  return { store, admin, expire, orphanRows, run };
}
function withVideo(s: ReturnType<typeof setup>, projectId: string, uploadedAt = now) {
  const key = mediaKey(OWNER, projectId, "v1", "video/mp4");
  s.store.put(key, 100, "video/mp4", uploadedAt);
  s.admin.rows.set(projectId, { project_id: projectId, owner_id: OWNER, media_key: key, thumb_key: null });
  return key;
}

describe("cleanup mode", () => {
  it("defaults to dry-run and only switches on with the exact word", () => {
    expect(cleanupModeFromEnv({})).toBe("dry-run");
    expect(cleanupModeFromEnv({ PROJECT_AUTODELETE: "true" })).toBe("dry-run");
    expect(cleanupModeFromEnv({ PROJECT_AUTODELETE: " ON " })).toBe("on");
  });
});

describe("dry run", () => {
  it("reports what it would do and changes nothing", async () => {
    const s = setup("dry-run");
    const key = withVideo(s, ids.old);
    s.orphanRows.push({ project_id: "gone", media_key: mediaKey(OWNER, "gone", "x", "video/mp4"), thumb_key: null });
    s.store.put(`${projectPrefix(OWNER, "zzz")}video-stray.mp4`, 5, "video/mp4", new Date(now.getTime() - 3 * DAY));
    const report = await s.run();
    expect(report).toMatchObject({ mode: "dry-run", warning: 1, skippedActiveJob: 1, orphanProjects: 1, strayObjects: 1, removedObjects: 0 });
    expect(report.expired).toEqual([{ projectId: ids.old, outcome: "would-delete" }]);
    expect(s.expire).not.toHaveBeenCalled();
    expect(s.store.objects.has(key)).toBe(true);
    expect(s.store.objects.size).toBe(2);
  });
});

describe("live run", () => {
  it("deletes idle projects through the existing flow, never one with a running job, and removes their video", async () => {
    const s = setup("on");
    const key = withVideo(s, ids.old);
    const report = await s.run();
    expect(s.expire).toHaveBeenCalledTimes(1);
    expect(s.expire.mock.calls[0][0]).toMatchObject({ p_project_id: ids.old, p_cutoff: ago(14) });
    expect(report.expired).toEqual([{ projectId: ids.old, outcome: "deleting" }]);
    expect(report.skippedActiveJob).toBe(1);
    expect(s.store.objects.has(key)).toBe(false);
  });

  it("keeps the video when the project was not deleted (opened meanwhile)", async () => {
    const s = setup("on", "recently_opened");
    const key = withVideo(s, ids.old);
    const report = await s.run();
    expect(report.expired).toEqual([{ projectId: ids.old, outcome: "recently_opened" }]);
    expect(s.store.objects.has(key)).toBe(true);
  });

  it("removes videos whose project no longer exists, then their rows", async () => {
    const s = setup("on");
    const key = mediaKey(OWNER, "gone", "x", "video/mp4");
    s.store.put(key, 10);
    s.admin.rows.set("gone", { project_id: "gone", owner_id: OWNER, media_key: key, thumb_key: null });
    s.orphanRows.push({ project_id: "gone", media_key: key, thumb_key: null });
    await s.run();
    expect(s.store.objects.has(key)).toBe(false);
    expect(s.admin.rows.has("gone")).toBe(false);
  });

  it("removes abandoned uploads older than a day but not fresh or referenced ones", async () => {
    const s = setup("on");
    const kept = withVideo(s, ids.fresh, new Date(now.getTime() - 5 * DAY));
    const fresh = `${projectPrefix(OWNER, ids.fresh)}video-inflight.mp4`;
    s.store.put(fresh, 1, "video/mp4", new Date(now.getTime() - 60_000));
    const stray = `${projectPrefix(OWNER, ids.fresh)}video-abandoned.mp4`;
    s.store.put(stray, 1, "video/mp4", new Date(now.getTime() - 2 * DAY));
    await s.run();
    expect(s.store.objects.has(kept)).toBe(true);
    expect(s.store.objects.has(fresh)).toBe(true);
    expect(s.store.objects.has(stray)).toBe(false);
  });

  it("stops with an error instead of guessing when the database call fails", async () => {
    const store = createMemoryObjectStore();
    const admin = createFakeAdmin({ list_inactive_projects: () => ({ data: null, error: { message: "down" } }) });
    await expect(runProjectCleanup({ mode: "on", now: () => now, admin: () => admin.client, store: () => store })).rejects.toThrow("CLEANUP_LIST_FAILED");
  });
});
