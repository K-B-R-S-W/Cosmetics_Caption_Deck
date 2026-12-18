/** Bucket settings from env. All optional: without them the app behaves as it did before stored videos. */
export type StorageConfig = {
  bucket: string;
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export function readStorageConfig(env: Record<string, string | undefined> = process.env): StorageConfig | null {
  const bucket = env.S3_BUCKET?.trim();
  const endpoint = env.S3_ENDPOINT_URL_S3?.trim();
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim();
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) return null;
  try {
    if (new URL(endpoint).protocol !== "https:") return null;
  } catch {
    return null;
  }
  return { bucket, endpoint, region: env.S3_REGION?.trim() || "auto", accessKeyId, secretAccessKey };
}

/**
 * Origins the browser talks to for uploads and playback: the endpoint and the
 * bucket's own subdomain (virtual-hosted style URLs). Used by the CSP.
 */
export function storageOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const config = readStorageConfig(env);
  if (!config) return [];
  const url = new URL(config.endpoint);
  return [url.origin, `${url.protocol}//${config.bucket}.${url.host}`];
}
