/** Rules shared by the browser and the server for stored source videos. */
export const MEDIA_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];
export const MEDIA_MAX_BYTES = 2 * 1024 * 1024 * 1024;
export const THUMB_MAX_BYTES = 512 * 1024;
export const UPLOAD_LINK_SECONDS = 15 * 60;
export const DOWNLOAD_LINK_SECONDS = 60 * 60;

export const EXPIRE_AFTER_DAYS = 14;
export const WARN_FROM_DAY = 11;
const DAY_MS = 24 * 60 * 60 * 1000;

const EXTENSION: Record<MediaType, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

export function isMediaType(value: unknown): value is MediaType {
  return typeof value === "string" && (MEDIA_TYPES as readonly string[]).includes(value);
}

/** Every object for a project lives under this prefix, so a sweep can tell whose it is. */
export function projectPrefix(ownerId: string, projectId: string): string {
  return `projects/${ownerId}/${projectId}/`;
}
export function mediaKey(ownerId: string, projectId: string, uploadId: string, type: MediaType): string {
  return `${projectPrefix(ownerId, projectId)}video-${uploadId}.${EXTENSION[type]}`;
}
export function thumbKey(ownerId: string, projectId: string, uploadId: string): string {
  return `${projectPrefix(ownerId, projectId)}thumb-${uploadId}.jpg`;
}
/** True when the key belongs to this project, so a client can never name someone else's object. */
export function keyBelongsTo(key: unknown, ownerId: string, projectId: string): key is string {
  return typeof key === "string" && key.startsWith(projectPrefix(ownerId, projectId)) && !key.includes("..") && key.length < 300;
}

export type Lifecycle =
  | { state: "active"; daysLeft: number }
  | { state: "warning"; daysLeft: number }
  | { state: "expired"; daysLeft: 0 };

/** Where a project is on its 14 day clock. Day 11 on is "warning"; 14 and later is "expired". */
export function projectLifecycle(lastOpenedAt: Date | string, now: Date): Lifecycle {
  const idleMs = Math.max(0, now.getTime() - new Date(lastOpenedAt).getTime());
  const idleDays = Math.floor(idleMs / DAY_MS);
  if (idleDays >= EXPIRE_AFTER_DAYS) return { state: "expired", daysLeft: 0 };
  const daysLeft = EXPIRE_AFTER_DAYS - idleDays;
  return idleDays >= WARN_FROM_DAY ? { state: "warning", daysLeft } : { state: "active", daysLeft };
}
export function cutoffFor(now: Date, days = EXPIRE_AFTER_DAYS): Date {
  return new Date(now.getTime() - days * DAY_MS);
}
export function warnCutoffFor(now: Date): Date {
  return cutoffFor(now, WARN_FROM_DAY);
}
