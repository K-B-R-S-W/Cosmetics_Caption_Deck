/**
 * Poster frames for the projects page, kept in this browser only (IndexedDB).
 * Keys include the account id. Failures are swallowed: a missing thumbnail is
 * never a reason to break the page or the editor.
 */
const DB_NAME = "captiondeck-thumbnails-v1";
const STORE = "thumbnails";
const key = (accountId: string, projectId: string) => `${accountId}:${projectId}`;

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("UNAVAILABLE"));
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export async function readThumbnail(accountId: string, projectId: string): Promise<Blob | null> {
  try {
    const value = await run("readonly", (store) => store.get(key(accountId, projectId)));
    return value instanceof Blob ? value : null;
  } catch { return null; }
}

export async function writeThumbnail(accountId: string, projectId: string, image: Blob): Promise<void> {
  try { await run("readwrite", (store) => store.put(image, key(accountId, projectId))); } catch {}
}

export async function clearThumbnail(accountId: string, projectId: string): Promise<void> {
  try { await run("readwrite", (store) => store.delete(key(accountId, projectId))); } catch {}
}

export function captureFrame(video: HTMLVideoElement, maxWidth = 480): Promise<Blob | null> {
  if (!video.videoWidth || !video.videoHeight || video.readyState < 2) return Promise.resolve(null);
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) return Promise.resolve(null);
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.78));
}
