import type { ListedObject, ObjectInfo, ObjectStore } from "./objectStore";

/** In-memory bucket for tests. Signed links are plain strings that name what they allow. */
export function createMemoryObjectStore(now: () => Date = () => new Date()) {
  const objects = new Map<string, { size: number; contentType: string; lastModified: Date }>();
  const store: ObjectStore & { objects: typeof objects; put(key: string, size: number, contentType?: string, at?: Date): void } = {
    objects,
    put(key, size, contentType = "video/mp4", at = now()) {
      objects.set(key, { size, contentType, lastModified: at });
    },
    async signUpload(key, contentType, contentLength, expiresIn) {
      return `memory://upload/${key}?type=${encodeURIComponent(contentType)}&size=${contentLength}&ttl=${expiresIn}`;
    },
    async signDownload(key, expiresIn) {
      return `memory://download/${key}?ttl=${expiresIn}`;
    },
    async head(key): Promise<ObjectInfo | null> {
      const o = objects.get(key);
      return o ? { size: o.size, contentType: o.contentType } : null;
    },
    async remove(key) {
      objects.delete(key);
    },
    async copy(fromKey, toKey) {
      const o = objects.get(fromKey);
      if (!o) throw new Error("NoSuchKey");
      objects.set(toKey, { ...o, lastModified: now() });
    },
    async list(prefix, limit = 1000): Promise<ListedObject[]> {
      return [...objects.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .slice(0, limit)
        .map(([key, o]) => ({ key, size: o.size, lastModified: o.lastModified }));
    },
  };
  return store;
}
