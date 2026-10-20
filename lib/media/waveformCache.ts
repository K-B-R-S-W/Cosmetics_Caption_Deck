import type { SourceFingerprintV1 } from "./sourceFingerprint";
import {
  WAVEFORM_PEAKS_FORMAT_VERSION,
  type WaveformPeaks,
} from "./waveform";

const DATABASE_NAME = "captiondeck-waveform-cache";
const DATABASE_VERSION = 1;
const STORE_NAME = "peaks";

type StoredWaveformPeaks = Omit<WaveformPeaks, "values"> & {
  values: ArrayBuffer;
};

export interface WaveformCache {
  load(fingerprint: SourceFingerprintV1): Promise<WaveformPeaks | null>;
  save(fingerprint: SourceFingerprintV1, peaks: WaveformPeaks): Promise<void>;
}

export function waveformCacheKey(fingerprint: SourceFingerprintV1): string {
  return [
    `peaks-v${WAVEFORM_PEAKS_FORMAT_VERSION}`,
    fingerprint.version,
    fingerprint.size,
    fingerprint.lastModified,
    fingerprint.duration,
    fingerprint.width,
    fingerprint.height,
    fingerprint.rotation,
    fingerprint.videoCodec,
    fingerprint.audioCodec,
    fingerprint.sampleSha256,
  ].join(":");
}

function openDatabase(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Waveform cache open failed"));
  });
}

async function request<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const result = operation(transaction.objectStore(STORE_NAME));
      result.onsuccess = () => resolve(result.result);
      result.onerror = () => reject(result.error ?? new Error("Waveform cache request failed"));
      transaction.onabort = () => reject(
        transaction.error ?? new Error("Waveform cache transaction aborted"),
      );
    });
  } finally {
    database.close();
  }
}

export const browserWaveformCache: WaveformCache = {
  async load(fingerprint) {
    if (typeof indexedDB === "undefined") return null;
    try {
      const stored = await request<StoredWaveformPeaks | undefined>(
        "readonly",
        (store) => store.get(waveformCacheKey(fingerprint)),
      );
      if (
        !stored ||
        stored.formatVersion !== WAVEFORM_PEAKS_FORMAT_VERSION ||
        stored.values.byteLength !== stored.bucketCount * 2 * Float32Array.BYTES_PER_ELEMENT
      ) {
        return null;
      }
      return { ...stored, values: new Float32Array(stored.values.slice(0)) };
    } catch {
      return null;
    }
  },
  async save(fingerprint, peaks) {
    if (typeof indexedDB === "undefined") return;
    const stored: StoredWaveformPeaks = {
      ...peaks,
      values: peaks.values.buffer.slice(
        peaks.values.byteOffset,
        peaks.values.byteOffset + peaks.values.byteLength,
      ) as ArrayBuffer,
    };
    await request<IDBValidKey>("readwrite", (store) =>
      store.put(stored, waveformCacheKey(fingerprint))
    );
  },
};

