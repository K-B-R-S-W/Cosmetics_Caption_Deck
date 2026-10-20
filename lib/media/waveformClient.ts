import type { SourceFingerprintV1 } from "./sourceFingerprint";
import {
  browserWaveformCache,
  type WaveformCache,
} from "./waveformCache";
import {
  WAVEFORM_PEAKS_FORMAT_VERSION,
  WAVEFORM_SAMPLE_RATE,
  waveformBucketCount,
  type WaveformPeaks,
} from "./waveform";

export type WaveformWorkerRequest =
  | Readonly<{
      type: "decode";
      requestId: string;
      file: File;
      durationMs: number;
      bucketCount: number;
    }>
  | Readonly<{ type: "cancel"; requestId: string }>;

export type WaveformWorkerResponse =
  | Readonly<{ type: "progress"; requestId: string; progress: number }>
  | Readonly<{
      type: "complete";
      requestId: string;
      durationMs: number;
      bucketCount: number;
      values: ArrayBuffer;
    }>
  | Readonly<{ type: "cancelled"; requestId: string }>
  | Readonly<{ type: "error"; requestId: string; code: "WAVEFORM_DECODE_FAILED" }>;

export interface WaveformWorkerLike {
  postMessage(message: WaveformWorkerRequest): void;
  addEventListener(type: "message", listener: (event: MessageEvent<WaveformWorkerResponse>) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent<WaveformWorkerResponse>) => void): void;
  terminate(): void;
}

export type WaveformLoadResult = Readonly<{
  peaks: WaveformPeaks;
  source: "cache" | "worker";
}>;

type WaveformClientDependencies = Readonly<{
  cache?: WaveformCache;
  createWorker?: () => WaveformWorkerLike;
  createRequestId?: () => string;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}>;

function defaultWorker(): WaveformWorkerLike {
  return new Worker(new URL("./waveform.worker.ts", import.meta.url), {
    type: "module",
    name: "captiondeck-waveform",
  });
}

export async function loadWaveformPeaks(
  file: File,
  fingerprint: SourceFingerprintV1,
  dependencies: WaveformClientDependencies = {},
): Promise<WaveformLoadResult> {
  const cache = dependencies.cache ?? browserWaveformCache;
  const cached = await cache.load(fingerprint);
  if (cached) return { peaks: cached, source: "cache" };
  if (dependencies.signal?.aborted) throw new DOMException("Aborted", "AbortError");

  const worker = (dependencies.createWorker ?? defaultWorker)();
  const requestId = dependencies.createRequestId?.() ?? crypto.randomUUID();
  const durationMs = Math.round(fingerprint.duration * 1_000);
  const bucketCount = waveformBucketCount(durationMs);
  return await new Promise<WaveformLoadResult>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      worker.removeEventListener("message", onMessage);
      dependencies.signal?.removeEventListener("abort", onAbort);
      worker.terminate();
    };
    const fail = (reason: unknown) => {
      if (settled) return;
      settled = true;
      finish();
      reject(reason);
    };
    const onAbort = () => {
      worker.postMessage({ type: "cancel", requestId });
      fail(new DOMException("Aborted", "AbortError"));
    };
    const onMessage = (event: MessageEvent<WaveformWorkerResponse>) => {
      const message = event.data;
      if (message.requestId !== requestId || settled) return;
      if (message.type === "progress") {
        dependencies.onProgress?.(message.progress);
        return;
      }
      if (message.type === "complete") {
        const peaks: WaveformPeaks = {
          formatVersion: WAVEFORM_PEAKS_FORMAT_VERSION,
          durationMs: message.durationMs,
          sampleRate: WAVEFORM_SAMPLE_RATE,
          bucketCount: message.bucketCount,
          values: new Float32Array(message.values),
        };
        settled = true;
        finish();
        void cache.save(fingerprint, peaks).catch(() => {});
        resolve({ peaks, source: "worker" });
        return;
      }
      fail(message.type === "cancelled"
        ? new DOMException("Aborted", "AbortError")
        : new Error("WAVEFORM_DECODE_FAILED"));
    };
    worker.addEventListener("message", onMessage);
    dependencies.signal?.addEventListener("abort", onAbort, { once: true });
    worker.postMessage({ type: "decode", requestId, file, durationMs, bucketCount });
  });
}

