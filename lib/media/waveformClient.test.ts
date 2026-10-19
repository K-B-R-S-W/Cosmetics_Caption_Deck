// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";

import type { SourceFingerprintV1 } from "./sourceFingerprint";
import type { WaveformPeaks } from "./waveform";
import {
  loadWaveformPeaks,
  type WaveformWorkerLike,
  type WaveformWorkerRequest,
  type WaveformWorkerResponse,
} from "./waveformClient";
import { waveformCacheKey, type WaveformCache } from "./waveformCache";

const fingerprint: SourceFingerprintV1 = {
  version: "v1",
  size: 100,
  lastModified: 200,
  duration: 2,
  width: 1920,
  height: 1080,
  rotation: 0,
  videoCodec: "avc",
  audioCodec: "aac",
  sampleSha256: "abc",
};

const peaks: WaveformPeaks = {
  formatVersion: 1,
  durationMs: 2_000,
  sampleRate: 4_000,
  bucketCount: 2,
  values: new Float32Array([-1, 1, -0.5, 0.5]),
};

function cache(hit: WaveformPeaks | null): WaveformCache & {
  load: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
} {
  return {
    load: vi.fn().mockResolvedValue(hit),
    save: vi.fn().mockResolvedValue(undefined),
  };
}

class MockWorker implements WaveformWorkerLike {
  messages: WaveformWorkerRequest[] = [];
  listener: ((event: MessageEvent<WaveformWorkerResponse>) => void) | null = null;
  terminate = vi.fn();
  postMessage(message: WaveformWorkerRequest) { this.messages.push(message); }
  addEventListener(_type: "message", listener: (event: MessageEvent<WaveformWorkerResponse>) => void) {
    this.listener = listener;
  }
  removeEventListener() { this.listener = null; }
  emit(message: WaveformWorkerResponse) {
    this.listener?.({ data: message } as MessageEvent<WaveformWorkerResponse>);
  }
}

describe("waveform cache and worker protocol", () => {
  it("keys peaks by the complete fingerprint and format version", () => {
    expect(waveformCacheKey(fingerprint)).toContain("peaks-v1:v1:100:200");
    expect(waveformCacheKey({ ...fingerprint, sampleSha256: "different" }))
      .not.toBe(waveformCacheKey(fingerprint));
  });

  it("returns a cache hit without creating a worker", async () => {
    const storage = cache(peaks);
    const createWorker = vi.fn();
    await expect(loadWaveformPeaks(new File([], "video.mp4"), fingerprint, {
      cache: storage,
      createWorker,
    })).resolves.toEqual({ peaks, source: "cache" });
    expect(createWorker).not.toHaveBeenCalled();
  });

  it("decodes a cache miss through the worker and stores transferred peaks", async () => {
    const storage = cache(null);
    const worker = new MockWorker();
    const onProgress = vi.fn();
    const loading = loadWaveformPeaks(new File([], "video.mp4"), fingerprint, {
      cache: storage,
      createWorker: () => worker,
      createRequestId: () => "request-1",
      onProgress,
    });
    await vi.waitFor(() => expect(worker.messages[0]).toMatchObject({
      type: "decode",
      requestId: "request-1",
    }));
    worker.emit({ type: "progress", requestId: "request-1", progress: 0.5 });
    worker.emit({
      type: "complete",
      requestId: "request-1",
      durationMs: 2_000,
      bucketCount: 2,
      values: peaks.values.slice().buffer,
    });

    const result = await loading;
    expect(onProgress).toHaveBeenCalledWith(0.5);
    expect(Array.from(result.peaks.values)).toEqual(Array.from(peaks.values));
    expect(result.source).toBe("worker");
    await vi.waitFor(() => expect(storage.save).toHaveBeenCalledOnce());
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("cancels and terminates the worker when the source changes", async () => {
    const worker = new MockWorker();
    const controller = new AbortController();
    const loading = loadWaveformPeaks(new File([], "video.mp4"), fingerprint, {
      cache: cache(null),
      createWorker: () => worker,
      createRequestId: () => "request-2",
      signal: controller.signal,
    });
    await vi.waitFor(() => expect(worker.messages).toHaveLength(1));
    controller.abort();

    await expect(loading).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.messages.at(-1)).toEqual({ type: "cancel", requestId: "request-2" });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
