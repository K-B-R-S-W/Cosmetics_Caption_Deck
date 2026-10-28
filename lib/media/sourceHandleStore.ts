const DATABASE_NAME = "captiondeck-local-source";
const DATABASE_VERSION = 1;
const STORE_NAME = "source-handles";

type ReadPermissionDescriptor = Readonly<{ mode: "read" }>;

export interface SourceFileHandle {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<File>;
  queryPermission?(
    descriptor?: ReadPermissionDescriptor,
  ): Promise<PermissionState>;
  requestPermission?(
    descriptor?: ReadPermissionDescriptor,
  ): Promise<PermissionState>;
}

export interface SourceHandleStore {
  load(projectId: string): Promise<SourceFileHandle | null>;
  save(projectId: string, handle: SourceFileHandle): Promise<void>;
  clear(projectId: string): Promise<void>;
  clearAccount?(accountId: string): Promise<void>;
}

function openDatabase(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
  });
}

async function runRequest<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const request = operation(transaction.objectStore(STORE_NAME));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
      transaction.onabort = () => reject(
        transaction.error ?? new Error("IndexedDB transaction aborted"),
      );
    });
  } finally {
    database.close();
  }
}

export const browserSourceHandleStore: SourceHandleStore = {
  async load(projectId) {
    if (typeof indexedDB === "undefined") return null;
    try {
      const value = await runRequest<SourceFileHandle | undefined>(
        "readonly",
        (store) => store.get(projectId),
      );
      return value?.kind === "file" ? value : null;
    } catch {
      return null;
    }
  },
  async save(projectId, handle) {
    if (typeof indexedDB === "undefined") return;
    await runRequest<IDBValidKey>("readwrite", (store) =>
      store.put(handle, projectId)
    );
  },
  async clearAccount(accountId) {
    if (typeof indexedDB === "undefined") return;
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const cursor = tx.objectStore(STORE_NAME).openCursor();
        cursor.onsuccess = () => {
          const entry = cursor.result;
          if (!entry) return;
          if (typeof entry.key === "string" && entry.key.startsWith(sourceAccountPrefix(accountId))) entry.delete();
          entry.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error ?? new Error("Local source erase failed"));
      });
    } finally { db.close(); }
  },
  async clear(projectId) {
    if (typeof indexedDB === "undefined") return;
    await runRequest<undefined>("readwrite", (store) => store.delete(projectId));
  },
};

export async function saveSourceHandle(
  projectId: string,
  handle: SourceFileHandle,
  store: SourceHandleStore = browserSourceHandleStore,
): Promise<void> {
  await store.save(projectId, handle);
}

export async function clearSourceHandle(
  projectId: string,
  store: SourceHandleStore = browserSourceHandleStore,
): Promise<void> {
  await store.clear(projectId);
}

export type SourceRecoveryResult =
  | Readonly<{
      status: "recovered";
      file: File;
      handle: SourceFileHandle;
    }>
  | Readonly<{ status: "permission-needed"; handle: SourceFileHandle }>
  | Readonly<{ status: "fallback" }>;

export async function recoverSourceFile(
  projectId: string,
  store: SourceHandleStore = browserSourceHandleStore,
  requestAccess = false,
): Promise<SourceRecoveryResult> {
  const handle = await store.load(projectId);
  if (!handle) return { status: "fallback" };

  try {
    let permission = await handle.queryPermission?.({ mode: "read" }) ?? "prompt";
    if (permission === "prompt" && !requestAccess) return { status: "permission-needed", handle };
    if (permission === "prompt") {
      permission = await handle.requestPermission?.({ mode: "read" }) ?? "denied";
    }
    if (permission !== "granted") return { status: "fallback" };

    return { status: "recovered", file: await handle.getFile(), handle };
  } catch {
    // A moved/deleted file leaves a stale handle. Clearing it makes the normal
    // picker the only recovery path on the next visit.
    await store.clear(projectId).catch(() => {});
    return { status: "fallback" };
  }
}

type FilePickerWindow = Window & {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<SourceFileHandle[]>;
};

export type SourcePickerResult =
  | Readonly<{ status: "selected"; file: File; handle: SourceFileHandle }>
  | Readonly<{ status: "unsupported" | "cancelled" }>;

export async function chooseSourceFile(
  browser: FilePickerWindow = window as FilePickerWindow,
): Promise<SourcePickerResult> {
  if (!browser.showOpenFilePicker) return { status: "unsupported" };
  try {
    const [handle] = await browser.showOpenFilePicker({
      multiple: false,
      types: [{
        description: "CaptionDeck video source",
        accept: {
          "video/mp4": [".mp4", ".m4v"],
          "video/quicktime": [".mov"],
        },
      }],
    });
    if (!handle) return { status: "cancelled" };
    return { status: "selected", file: await handle.getFile(), handle };
  } catch {
    return { status: "cancelled" };
  }
}

// Old unversioned project keys are never adopted by the reconnect coordinator.
const sourceAccountPrefix = (accountId: string) => `v2:${encodeURIComponent(accountId)}:`;
export function sourceHandleKey(accountId: string, projectId: string): string {
  if (!accountId || !projectId) throw new TypeError("Owned source context required");
  return sourceAccountPrefix(accountId) + encodeURIComponent(projectId);
}
export async function eraseAccountSources(accountId: string, store = browserSourceHandleStore): Promise<void> {
  await store.clearAccount?.(accountId);
}
