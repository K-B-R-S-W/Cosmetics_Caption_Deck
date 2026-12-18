/** What the app needs from a bucket. One real implementation (S3 / Tigris) and one in memory for tests. */
export type ObjectInfo = { size: number; contentType: string | null };
export type ListedObject = { key: string; size: number; lastModified: Date };

export interface ObjectStore {
  /** A short-lived link the browser can PUT the file to. */
  signUpload(key: string, contentType: string, contentLength: number, expiresInSeconds: number): Promise<string>;
  /** A short-lived link the browser can GET the file from. */
  signDownload(key: string, expiresInSeconds: number): Promise<string>;
  head(key: string): Promise<ObjectInfo | null>;
  remove(key: string): Promise<void>;
  copy(fromKey: string, toKey: string): Promise<void>;
  list(prefix: string, limit?: number): Promise<ListedObject[]>;
}
