import { MEDIA_MAX_BYTES, isMediaType, type MediaType } from "./projectMediaRules";

export type StoredMediaInfo = { size: number; type: MediaType; name: string; lastModified: number; url: string };
export type RemoteMedia = { enabled: boolean; media: StoredMediaInfo | null; thumbnailUrl: string | null };

const JSON_HEADERS = { "Content-Type": "application/json" };
const endpoint = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/media`;

export function parseMediaState(value: unknown): RemoteMedia | null {
  if (!value || typeof value !== "object") return null;
  const v = value as { enabled?: unknown; media?: unknown; thumbnailUrl?: unknown };
  if (v.enabled === false) return { enabled: false, media: null, thumbnailUrl: null };
  if (v.enabled !== true) return null;
  let media: StoredMediaInfo | null = null;
  if (v.media) {
    const m = v.media as Partial<StoredMediaInfo>;
    if (typeof m.size !== "number" || !isMediaType(m.type) || typeof m.name !== "string" || typeof m.lastModified !== "number" || typeof m.url !== "string") return null;
    media = { size: m.size, type: m.type, name: m.name, lastModified: m.lastModified, url: m.url };
  }
  return { enabled: true, media, thumbnailUrl: typeof v.thumbnailUrl === "string" ? v.thumbnailUrl : null };
}

/** Opening a project: also resets its 14 day clock on the server. */
export async function fetchMediaState(projectId: string, signal?: AbortSignal): Promise<RemoteMedia> {
  const response = await fetch(endpoint(projectId), { cache: "no-store", signal });
  if (!response.ok) throw new Error("MEDIA_STATE_FAILED");
  const state = parseMediaState(await response.json());
  if (!state) throw new Error("MEDIA_STATE_INVALID");
  return state;
}

/** Whether this file is already what is stored, so it is not uploaded again. */
export function sameAsStored(media: StoredMediaInfo | null, file: Pick<File, "size" | "name" | "lastModified">): boolean {
  return Boolean(media) && media!.size === file.size && media!.name === file.name && media!.lastModified === file.lastModified;
}
export function canStore(file: Pick<File, "size" | "type">): boolean {
  return file.size > 0 && file.size <= MEDIA_MAX_BYTES && isMediaType(file.type);
}

async function post(projectId: string, method: "POST" | "PATCH", body: Record<string, unknown>) {
  const response = await fetch(endpoint(projectId), { method, headers: JSON_HEADERS, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`MEDIA_${method}_FAILED`);
  return response.json() as Promise<{ key: string; uploadUrl: string }>;
}

function put(url: string, body: Blob, type: string, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", type);
    request.upload.onprogress = (event) => event.lengthComputable && onProgress?.(event.loaded / event.total);
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(new Error("UPLOAD_REJECTED")));
    request.onerror = () => reject(new Error("UPLOAD_FAILED"));
    request.onabort = () => reject(new Error("UPLOAD_ABORTED"));
    signal?.addEventListener("abort", () => request.abort(), { once: true });
    request.send(body);
  });
}

/** Sends the file straight to the bucket with a one-use link, then tells the server it arrived. */
export async function uploadVideo(projectId: string, file: File, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  const meta = { kind: "video", size: file.size, type: file.type, name: file.name, lastModified: file.lastModified };
  const { key, uploadUrl } = await post(projectId, "POST", meta);
  await put(uploadUrl, file, file.type, onProgress, signal);
  await post(projectId, "PATCH", { ...meta, key });
}

export async function uploadThumbnail(projectId: string, image: Blob): Promise<void> {
  const meta = { kind: "thumb", size: image.size, type: "image/jpeg" };
  const { key, uploadUrl } = await post(projectId, "POST", meta);
  await put(uploadUrl, image, "image/jpeg");
  await post(projectId, "PATCH", { ...meta, key });
}

/** Downloads the stored video and rebuilds the File the editor expects, with its original name and date. */
export async function downloadVideo(media: StoredMediaInfo, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<File> {
  const response = await fetch(media.url, { signal });
  if (!response.ok || !response.body) throw new Error("DOWNLOAD_FAILED");
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value as Uint8Array<ArrayBuffer>);
    received += value.byteLength;
    onProgress?.(Math.min(1, received / media.size));
  }
  if (received !== media.size) throw new Error("DOWNLOAD_INCOMPLETE");
  return new File(chunks, media.name, { type: media.type, lastModified: media.lastModified });
}
