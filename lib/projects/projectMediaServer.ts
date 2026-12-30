import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { defaultObjectStore } from "@/lib/storage/s3ObjectStore";
import type { ObjectStore } from "@/lib/storage/objectStore";
import {
  DOWNLOAD_LINK_SECONDS,
  MEDIA_MAX_BYTES,
  THUMB_MAX_BYTES,
  UPLOAD_LINK_SECONDS,
  isMediaType,
  keyBelongsTo,
  mediaKey,
  projectPrefix,
  thumbKey,
  type MediaType,
} from "./projectMediaRules";
import { ProjectError } from "./projectState";

export type StoredMedia = { size: number; type: MediaType; name: string; lastModified: number; url: string };
export type MediaState = { enabled: false } | { enabled: true; media: StoredMedia | null; thumbnailUrl: string | null };
export type UploadKind = "video" | "thumb";
export type UploadRequest = { kind: UploadKind; size: number; type: string; name: string; lastModified: number };
export type CompleteRequest = UploadRequest & { key: string };

type Row = {
  project_id: string;
  owner_id: string;
  last_opened_at: string;
  media_key: string | null;
  media_size: number | null;
  media_type: string | null;
  media_name: string | null;
  media_modified: number | null;
  thumb_key: string | null;
};
type Admin = ReturnType<typeof createAdminClient>;
export type MediaDeps = {
  admin: () => Admin;
  store: () => ObjectStore | null;
  now: () => Date;
  newId: () => string;
};
const defaults: MediaDeps = { admin: createAdminClient, store: defaultObjectStore, now: () => new Date(), newId: randomUUID };

const KEEP_ALIVE_EVERY_MS = 60 * 60 * 1000;
const FILE_NAME = /^[^/\\:\u0000-\u001f\u007f-\u009f]{1,255}$/;
function fail(code: "VALIDATION" | "NOT_FOUND" | "BACKEND_FAILURE"): never {
  throw new ProjectError(code);
}
function checkUpload(input: UploadRequest) {
  const max = input.kind === "video" ? MEDIA_MAX_BYTES : THUMB_MAX_BYTES;
  if (input.kind !== "video" && input.kind !== "thumb") fail("VALIDATION");
  if (!Number.isInteger(input.size) || input.size < 1 || input.size > max) fail("VALIDATION");
  if (input.kind === "video") {
    if (!isMediaType(input.type)) fail("VALIDATION");
    if (typeof input.name !== "string" || !FILE_NAME.test(input.name)) fail("VALIDATION");
    if (!Number.isSafeInteger(input.lastModified) || input.lastModified < 0) fail("VALIDATION");
  } else if (input.type !== "image/jpeg") fail("VALIDATION");
}

export function createProjectMedia(deps: Partial<MediaDeps> = {}) {
  const d = { ...defaults, ...deps };
  const table = () => d.admin().from("project_storage");

  async function row(projectId: string): Promise<Row | null> {
    const { data, error } = await table().select("*").eq("project_id", projectId).maybeSingle();
    if (error) fail("BACKEND_FAILURE");
    return (data as Row | null) ?? null;
  }
  /**
   * Creates the timer row if missing and marks the project as opened now. A row that already
   * belongs to another account is left alone: the owner never changes after the row exists.
   */
  async function touch(ownerId: string, projectId: string) {
    const existing = await row(projectId);
    if (existing && existing.owner_id !== ownerId) return;
    const opened = d.now().toISOString();
    const { error } = existing
      ? await table().update({ last_opened_at: opened }).eq("project_id", projectId).eq("owner_id", ownerId)
      : await table().upsert({ project_id: projectId, owner_id: ownerId, last_opened_at: opened }, { onConflict: "project_id", ignoreDuplicates: true });
    if (error) fail("BACKEND_FAILURE");
  }
  /**
   * Resets the 14 day clock of a project that is being worked on, at most once an hour. Opening the
   * video list does it too, but one lost request there must not leave a project in use to be deleted.
   */
  async function keepAlive(ownerId: string, projectId: string): Promise<void> {
    try {
      const existing = await row(projectId);
      if (existing && d.now().getTime() - new Date(existing.last_opened_at).getTime() < KEEP_ALIVE_EVERY_MS) return;
      await touch(ownerId, projectId);
    } catch { /* The next save or visit does it. */ }
  }
  async function removeQuietly(store: ObjectStore, key: string | null | undefined) {
    if (key) await store.remove(key).catch(() => {});
  }

  return {
    touch,
    keepAlive,

    async get(ownerId: string, projectId: string): Promise<MediaState> {
      const store = d.store();
      if (!store) return { enabled: false };
      await touch(ownerId, projectId);
      const r = await row(projectId);
      if (!r || r.owner_id !== ownerId) return { enabled: true, media: null, thumbnailUrl: null };
      const media =
        r.media_key && r.media_size && isMediaType(r.media_type) && r.media_name
          ? {
              size: Number(r.media_size),
              type: r.media_type,
              name: r.media_name,
              lastModified: Number(r.media_modified ?? 0),
              url: await store.signDownload(r.media_key, DOWNLOAD_LINK_SECONDS),
            }
          : null;
      const thumbnailUrl = r.thumb_key ? await store.signDownload(r.thumb_key, DOWNLOAD_LINK_SECONDS) : null;
      return { enabled: true, media, thumbnailUrl };
    },

    async startUpload(ownerId: string, projectId: string, input: UploadRequest) {
      const store = d.store();
      if (!store) fail("NOT_FOUND");
      checkUpload(input);
      const id = d.newId();
      const key =
        input.kind === "video"
          ? mediaKey(ownerId, projectId, id, input.type as MediaType)
          : thumbKey(ownerId, projectId, id);
      return { key, uploadUrl: await store.signUpload(key, input.type, input.size, UPLOAD_LINK_SECONDS) };
    },

    async completeUpload(ownerId: string, projectId: string, input: CompleteRequest): Promise<void> {
      const store = d.store();
      if (!store) fail("NOT_FOUND");
      checkUpload(input);
      if (!keyBelongsTo(input.key, ownerId, projectId)) fail("VALIDATION");
      const expectedPrefix = input.kind === "video" ? "video-" : "thumb-";
      if (!input.key.slice(projectPrefix(ownerId, projectId).length).startsWith(expectedPrefix)) fail("VALIDATION");
      const info = await store.head(input.key);
      if (!info || info.size !== input.size) {
        await removeQuietly(store, input.key);
        fail("VALIDATION");
      }
      await touch(ownerId, projectId);
      const before = await row(projectId);
      const patch =
        input.kind === "video"
          ? {
              media_key: input.key,
              media_size: input.size,
              media_type: input.type,
              media_name: input.name,
              media_modified: input.lastModified,
              media_uploaded_at: d.now().toISOString(),
            }
          : { thumb_key: input.key };
      const { error } = await table().update(patch).eq("project_id", projectId).eq("owner_id", ownerId);
      if (error) {
        await removeQuietly(store, input.key);
        fail("BACKEND_FAILURE");
      }
      // The new file is in place; the one it replaced is no longer referenced.
      const previous = input.kind === "video" ? before?.media_key : before?.thumb_key;
      if (previous && previous !== input.key) await removeQuietly(store, previous);
    },

    /** Removes the stored video and thumbnail. The timer row stays. */
    async removeMedia(ownerId: string, projectId: string): Promise<void> {
      const store = d.store();
      if (!store) return;
      const r = await row(projectId);
      if (!r || r.owner_id !== ownerId) return;
      const { error } = await table()
        .update({ media_key: null, media_size: null, media_type: null, media_name: null, media_modified: null, media_uploaded_at: null, thumb_key: null })
        .eq("project_id", projectId)
        .eq("owner_id", ownerId);
      if (error) fail("BACKEND_FAILURE");
      await removeQuietly(store, r.media_key);
      await removeQuietly(store, r.thumb_key);
    },

    /** Gives a duplicated project its own copy of the video, so deleting one never breaks the other. */
    async copyMedia(ownerId: string, fromProjectId: string, toProjectId: string): Promise<void> {
      const store = d.store();
      if (!store) return;
      const r = await row(fromProjectId);
      if (!r || r.owner_id !== ownerId || !r.media_key || !isMediaType(r.media_type)) {
        await touch(ownerId, toProjectId);
        return;
      }
      const id = d.newId();
      const newMedia = mediaKey(ownerId, toProjectId, id, r.media_type);
      const newThumb = r.thumb_key ? thumbKey(ownerId, toProjectId, id) : null;
      await store.copy(r.media_key, newMedia);
      if (newThumb && r.thumb_key) await store.copy(r.thumb_key, newThumb).catch(() => {});
      const { error } = await table().upsert(
        {
          project_id: toProjectId,
          owner_id: ownerId,
          last_opened_at: d.now().toISOString(),
          media_key: newMedia,
          media_size: r.media_size,
          media_type: r.media_type,
          media_name: r.media_name,
          media_modified: r.media_modified,
          media_uploaded_at: d.now().toISOString(),
          thumb_key: newThumb,
        },
        { onConflict: "project_id" },
      );
      if (error) {
        await removeQuietly(store, newMedia);
        await removeQuietly(store, newThumb);
        fail("BACKEND_FAILURE");
      }
    },
  };
}
export type ProjectMedia = ReturnType<typeof createProjectMedia>;
export const projectMedia = createProjectMedia();
