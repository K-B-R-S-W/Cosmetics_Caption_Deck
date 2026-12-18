import "server-only";
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { readStorageConfig, type StorageConfig } from "./config";
import type { ListedObject, ObjectInfo, ObjectStore } from "./objectStore";

function notFound(error: unknown): boolean {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === "NotFound" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
}

export function createS3ObjectStore(config: StorageConfig): ObjectStore {
  const client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
  const Bucket = config.bucket;
  return {
    signUpload: (key, contentType, contentLength, expiresIn) =>
      getSignedUrl(client, new PutObjectCommand({ Bucket, Key: key, ContentType: contentType, ContentLength: contentLength }), {
        expiresIn,
        // The size and type are part of the signature: the link only accepts exactly this file.
        signableHeaders: new Set(["content-type", "content-length"]),
      }),
    signDownload: (key, expiresIn) => getSignedUrl(client, new GetObjectCommand({ Bucket, Key: key }), { expiresIn }),
    async head(key): Promise<ObjectInfo | null> {
      try {
        const r = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
        return { size: Number(r.ContentLength ?? 0), contentType: r.ContentType ?? null };
      } catch (error) {
        if (notFound(error)) return null;
        throw error;
      }
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
    async copy(fromKey, toKey) {
      await client.send(new CopyObjectCommand({ Bucket, Key: toKey, CopySource: `${Bucket}/${encodeURIComponent(fromKey).replace(/%2F/g, "/")}` }));
    },
    async list(prefix, limit = 1000): Promise<ListedObject[]> {
      const r = await client.send(new ListObjectsV2Command({ Bucket, Prefix: prefix, MaxKeys: Math.min(limit, 1000) }));
      return (r.Contents ?? []).map((o) => ({ key: o.Key ?? "", size: Number(o.Size ?? 0), lastModified: o.LastModified ?? new Date(0) }));
    },
  };
}

let cached: ObjectStore | null | undefined;
/** The bucket from env, or null when storage is not configured. */
export function defaultObjectStore(): ObjectStore | null {
  if (cached === undefined) {
    const config = readStorageConfig();
    cached = config ? createS3ObjectStore(config) : null;
  }
  return cached;
}
