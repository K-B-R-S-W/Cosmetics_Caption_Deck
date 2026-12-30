import { describe, expect, it } from "vitest";
import { createMemoryObjectStore } from "@/lib/storage/memoryObjectStore";
import { createProjectMedia } from "./projectMediaServer";
import { createFakeAdmin } from "./projectStorageFake";
import { mediaKey, projectPrefix } from "./projectMediaRules";
import { ProjectError } from "./projectState";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";
const P1 = "22222222-2222-4222-8222-222222222222";
const P2 = "33333333-3333-4333-8333-333333333333";
const video = { kind: "video" as const, size: 5000, type: "video/mp4", name: "clip.mp4", lastModified: 1700000000000 };

function setup(configured = true) {
  const store = createMemoryObjectStore();
  const admin = createFakeAdmin();
  let n = 0;
  const media = createProjectMedia({
    admin: () => admin.client, store: () => (configured ? store : null),
    now: () => new Date("2026-12-20T12:00:00Z"), newId: () => `id${++n}`,
  });
  return { store, admin, media };
}
async function upload(s: ReturnType<typeof setup>, project = P1, req = video) {
  const { key } = await s.media.startUpload(OWNER, project, req);
  s.store.put(key, req.size, req.type);
  await s.media.completeUpload(OWNER, project, { ...req, key });
  return key;
}
const code = (p: Promise<unknown>) => p.then(() => null, (e) => (e instanceof ProjectError ? e.code : "OTHER"));

describe("stored project video", () => {
  it("does nothing when no bucket is configured", async () => {
    const s = setup(false);
    expect(await s.media.get(OWNER, P1)).toEqual({ enabled: false });
    expect(await code(s.media.startUpload(OWNER, P1, video))).toBe("NOT_FOUND");
    await expect(s.media.removeMedia(OWNER, P1)).resolves.toBeUndefined();
    expect(s.admin.rows.size).toBe(0);
  });

  it("saving resets the 14 day clock at most once an hour, and never for someone else's project", async () => {
    const s = setup();
    await s.media.keepAlive(OWNER, P1);
    const now = "2026-12-20T12:00:00.000Z";
    expect(s.admin.rows.get(P1)).toMatchObject({ owner_id: OWNER, last_opened_at: now });
    const set = (at: string) => { s.admin.rows.get(P1)!.last_opened_at = at; };
    set("2026-12-20T11:30:00.000Z");
    await s.media.keepAlive(OWNER, P1);
    expect(s.admin.rows.get(P1)!.last_opened_at).toBe("2026-12-20T11:30:00.000Z");
    set("2026-12-07T12:00:00.000Z");
    await s.media.keepAlive(OTHER, P1);
    expect(s.admin.rows.get(P1)!.last_opened_at).toBe("2026-12-07T12:00:00.000Z");
    await s.media.keepAlive(OWNER, P1);
    expect(s.admin.rows.get(P1)!.last_opened_at).toBe(now);
    set("2026-12-07T12:00:00.000Z");
    s.admin.failNext.write = true;
    await expect(s.media.keepAlive(OWNER, P1)).resolves.toBeUndefined();
  });

  it("signs an upload for exactly this file and keeps it under the project prefix", async () => {
    const s = setup();
    const { key, uploadUrl } = await s.media.startUpload(OWNER, P1, video);
    expect(key.startsWith(projectPrefix(OWNER, P1))).toBe(true);
    expect(uploadUrl).toContain("size=5000");
    expect(uploadUrl).toContain("type=video%2Fmp4");
  });

  it("rejects wrong types, oversized files and odd names", async () => {
    const s = setup();
    expect(await code(s.media.startUpload(OWNER, P1, { ...video, type: "application/zip" }))).toBe("VALIDATION");
    expect(await code(s.media.startUpload(OWNER, P1, { ...video, size: 3 * 1024 ** 3 }))).toBe("VALIDATION");
    expect(await code(s.media.startUpload(OWNER, P1, { ...video, size: 0 }))).toBe("VALIDATION");
    expect(await code(s.media.startUpload(OWNER, P1, { ...video, name: "../x.mp4" }))).toBe("VALIDATION");
    expect(await code(s.media.startUpload(OWNER, P1, { ...video, kind: "thumb", type: "video/mp4" }))).toBe("VALIDATION");
  });

  it("records the video only after the object really arrived at the declared size", async () => {
    const s = setup();
    const { key } = await s.media.startUpload(OWNER, P1, video);
    expect(await code(s.media.completeUpload(OWNER, P1, { ...video, key }))).toBe("VALIDATION");
    s.store.put(key, 4999);
    expect(await code(s.media.completeUpload(OWNER, P1, { ...video, key }))).toBe("VALIDATION");
    expect(s.store.objects.has(key)).toBe(false);
    expect((await s.media.get(OWNER, P1) as { media: unknown }).media).toBeNull();
  });

  it("refuses to record someone else's object", async () => {
    const s = setup();
    const foreign = mediaKey(OTHER, P2, "x", "video/mp4");
    s.store.put(foreign, 5000);
    expect(await code(s.media.completeUpload(OWNER, P1, { ...video, key: foreign }))).toBe("VALIDATION");
    const thumbAsVideo = `${projectPrefix(OWNER, P1)}thumb-x.jpg`;
    s.store.put(thumbAsVideo, 5000);
    expect(await code(s.media.completeUpload(OWNER, P1, { ...video, key: thumbAsVideo }))).toBe("VALIDATION");
  });

  it("returns a playback link with the original name and date, and starts the clock", async () => {
    const s = setup();
    await upload(s);
    const state = await s.media.get(OWNER, P1);
    expect(state).toMatchObject({ enabled: true, media: { size: 5000, type: "video/mp4", name: "clip.mp4", lastModified: 1700000000000 } });
    expect((state as { media: { url: string } }).media.url).toContain("ttl=3600");
    expect(s.admin.rows.get(P1)?.last_opened_at).toBe("2026-12-20T12:00:00.000Z");
  });

  it("never shows one account another account's video", async () => {
    const s = setup();
    await upload(s);
    expect(await s.media.get(OTHER, P1)).toEqual({ enabled: true, media: null, thumbnailUrl: null });
  });

  it("replaces the old object when a new video is saved", async () => {
    const s = setup();
    const first = await upload(s);
    const second = await upload(s, P1, { ...video, size: 7000, name: "new.mp4" });
    expect(first).not.toBe(second);
    expect(s.store.objects.has(first)).toBe(false);
    expect(s.store.objects.has(second)).toBe(true);
  });

  it("removes the video and thumbnail but keeps the timer row", async () => {
    const s = setup();
    const key = await upload(s);
    const t = await s.media.startUpload(OWNER, P1, { kind: "thumb", size: 900, type: "image/jpeg", name: "", lastModified: 0 });
    s.store.put(t.key, 900, "image/jpeg");
    await s.media.completeUpload(OWNER, P1, { kind: "thumb", size: 900, type: "image/jpeg", name: "", lastModified: 0, key: t.key });
    await s.media.removeMedia(OWNER, P1);
    expect(s.store.objects.size).toBe(0);
    expect(key && s.admin.rows.get(P1)?.media_key).toBeNull();
    expect(s.admin.rows.has(P1)).toBe(true);
  });

  it("gives a duplicate its own copy, so deleting one never breaks the other", async () => {
    const s = setup();
    const original = await upload(s);
    await s.media.copyMedia(OWNER, P1, P2);
    const copyKey = s.admin.rows.get(P2)?.media_key as string;
    expect(copyKey.startsWith(projectPrefix(OWNER, P2))).toBe(true);
    expect(copyKey).not.toBe(original);
    await s.media.removeMedia(OWNER, P1);
    expect(s.store.objects.has(copyKey)).toBe(true);
    expect((await s.media.get(OWNER, P2) as { media: { name: string } }).media.name).toBe("clip.mp4");
  });

  it("copying a project with no stored video only starts the copy's clock", async () => {
    const s = setup();
    await s.media.copyMedia(OWNER, P1, P2);
    expect(s.admin.rows.get(P2)?.media_key ?? null).toBeNull();
    expect(s.admin.rows.has(P2)).toBe(true);
  });

  it("cleans up the copied object if recording it fails", async () => {
    const s = setup();
    await upload(s);
    const before = s.store.objects.size;
    s.admin.failNext.write = true;
    expect(await code(s.media.copyMedia(OWNER, P1, P2))).toBe("BACKEND_FAILURE");
    expect(s.store.objects.size).toBe(before);
  });
});
