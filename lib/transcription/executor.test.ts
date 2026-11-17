import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  executeTranscriptionJob,
  type ExecutorDependencies,
} from "./executor";

function pcmWavBlob(seconds = 1): Blob {
  const dataLength = 32_000 * seconds;
  const buffer = new ArrayBuffer(44 + dataLength);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const ascii = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      bytes[offset + index] = value.charCodeAt(index);
    }
  };
  ascii(0, "RIFF"); view.setUint32(4, 36 + dataLength, true); ascii(8, "WAVE");
  ascii(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, 16_000, true);
  view.setUint32(28, 32_000, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); ascii(36, "data"); view.setUint32(40, dataLength, true);
  return new Blob([buffer], { type: "audio/wav" });
}

function dependencies(overrides: Partial<ExecutorDependencies> = {}): ExecutorDependencies {
  const blob = pcmWavBlob();
  return {
    claim: vi.fn().mockResolvedValue({
      data: {
        outcome_code: "CLAIMED",
        claimed_audio_path: "owner/project/job/audio",
        claimed_project_id: "22222222-2222-4222-8222-222222222222",
        claimed_expected_audio_bytes: blob.size,
        claimed_actual_audio_bytes: blob.size,
        claimed_model: "gemini-4-hydrogen",
        claimed_attempt_count: 1,
      },
      error: null,
    }),
    download: vi.fn().mockResolvedValue(blob),
    generate: vi.fn().mockResolvedValue({
      text: '[{"start":"00:00","end":"00:00.6","text":"Hello"}]',
    }),
    complete: vi.fn().mockImplementation(async ({ result, metadata }) => ({
      data: {
        outcome_code: "COMPLETED",
        cleanup_audio_path: "owner/project/job/audio",
        cleanup_token: "33333333-3333-4333-8333-333333333333",
        stored_result: result,
        stored_metadata: metadata,
      },
      error: null,
    })),
    fail: vi.fn().mockResolvedValue({
      data: { outcome_code: "FAILED", retry_until: "2026-10-15T12:00:00Z" },
      error: null,
    }),
    deleteObject: vi.fn().mockResolvedValue({ error: null }),
    markCleanupSucceeded: vi.fn().mockResolvedValue(true),
    markCleanupFailed: vi.fn().mockResolvedValue(true),
    createLeaseOwner: () => "44444444-4444-4444-8444-444444444444",
    ...overrides,
  };
}

describe("executeTranscriptionJob", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => undefined));

  it.each([undefined, "gemini-3.1-pro-preview"])("records exhausted 504 diagnostics with fallback %s", async (fallbackModel) => {
    const deps = dependencies({ fallbackModel, sleep: async () => undefined, generate: vi.fn().mockRejectedValue({ status: 504, body: "private provider body", url: "private URL" }) });
    const response = await executeTranscriptionJob({ mode: "initial", userId: "user", jobId: "job" }, deps);
    const expected = { providerStatus: 504, providerAttempts: fallbackModel ? 3 : 2, fallbackTried: Boolean(fallbackModel) };
    expect(response.body).toMatchObject({ errorCode: "PROVIDER_FAILED", ...expected });
    expect(deps.fail).toHaveBeenCalledWith(expect.objectContaining({ errorCode: "PROVIDER_FAILED" }));
    expect(deps.generate).toHaveBeenCalledTimes(expected.providerAttempts);
    expect(console.error).toHaveBeenCalledWith("[transcription-executor] request failed", expect.objectContaining(expected));
    expect(JSON.stringify([response.body, vi.mocked(deps.fail).mock.calls, vi.mocked(console.error).mock.calls])).not.toContain("private");
  });

  it("persists budget exhaustion after one slow Hydrogen ceiling", async () => {
    let now = 0;
    const deps = dependencies({ now: () => now, random: () => 0,
      download: async () => { now += 65_000; return pcmWavBlob(); },
      sleep: async (delay) => { now += delay; },
      generate: vi.fn().mockImplementation(async ({ timeoutMs }) => { expect(timeoutMs).toBe(160_000); now += timeoutMs; throw { status: 504 }; }),
    });
    const response = await executeTranscriptionJob({ mode: "initial", userId: "user", jobId: "job" }, deps);
    expect(response.body).toMatchObject({ errorCode: "PROVIDER_BUDGET_EXHAUSTED", providerStatus: 504, providerAttempts: 1, fallbackTried: false });
    expect(deps.fail).toHaveBeenCalledWith(expect.objectContaining({ errorCode: "PROVIDER_BUDGET_EXHAUSTED" }));
    expect(deps.generate).toHaveBeenCalledTimes(1);
    expect(now).toBeLessThan(285_000);
  });

  it("waits for capacity, retries automatically and releases the slot", async () => {
    const deps = dependencies({
      acquireSlot: vi.fn().mockResolvedValueOnce("waiting").mockResolvedValue("acquired"),
      releaseSlot: vi.fn(), sleep: async () => undefined,
      progress: vi.fn().mockResolvedValue(true),
      generate: vi.fn().mockRejectedValueOnce({ status: 429 }).mockResolvedValue({ text: '[{"start":"00:00","end":"00:01","text":"Hello"}]' }),
    });
    expect((await executeTranscriptionJob({ mode: "initial", userId: "user", jobId: "job" }, deps)).status).toBe(200);
    expect(deps.acquireSlot).toHaveBeenCalledTimes(2);
    expect(deps.progress).toHaveBeenCalledWith("job",expect.any(String),"retrying",2);
    expect(deps.releaseSlot).toHaveBeenCalledOnce();
  });

  it("flag off keeps the exact immediate-cleanup path and never calls the aligner", async () => {
    const enqueue = vi.fn();
    const deps = dependencies();
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.status).toBe(200);
    expect(response.body).not.toHaveProperty("alignmentEnqueued");
    expect(enqueue).not.toHaveBeenCalled();
    expect(deps.deleteObject).toHaveBeenCalledOnce();
    expect(deps.markCleanupSucceeded).toHaveBeenCalledOnce();
    expect(vi.mocked(deps.deleteObject).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(deps.markCleanupSucceeded).mock.invocationCallOrder[0],
    );
  });

  it("flag on skips immediate cleanup and reports the start flag", async () => {
    const enqueue = vi.fn().mockResolvedValue({ enqueued: true, shouldStart: true });
    const deps = dependencies({
      alignment: { maxAudioSec: 300, enqueue },
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: "completed",
      cleanupPending: true,
      alignmentEnqueued: true,
      alignmentStart: true,
    });
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      jobId: "job",
      userId: "user",
      durationSeconds: 1,
      wordSnapshot: [{ id: "c1w1", text: "Hello" }],
    }));
    expect(deps.deleteObject).not.toHaveBeenCalled();
    expect(deps.markCleanupSucceeded).not.toHaveBeenCalled();
  });

  it("falls back to immediate cleanup when enqueue throws", async () => {
    const deps = dependencies({
      alignment: {
        maxAudioSec: 300,
        enqueue: vi.fn().mockRejectedValue(new Error("private alignment error")),
      },
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.status).toBe(200);
    expect(response.body).not.toHaveProperty("alignmentEnqueued");
    expect(deps.deleteObject).toHaveBeenCalledOnce();
    expect(JSON.stringify(response)).not.toContain("private alignment error");
  });

  it("does not enqueue ALREADY_COMPLETED replays", async () => {
    const enqueue = vi.fn();
    const deps = dependencies({
      claim: vi.fn().mockResolvedValue({
        data: {
          outcome_code: "ALREADY_COMPLETED",
          persisted_result: { version: 1, captions: [] },
          persisted_metadata: { model: "gemini-3.1-pro-preview" },
          persisted_cleanup_pending: true,
        },
        error: null,
      }),
      alignment: { maxAudioSec: 300, enqueue },
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.status).toBe(200);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("does not enqueue audio above the alignment limit", async () => {
    const enqueue = vi.fn();
    const deps = dependencies({
      alignment: { maxAudioSec: 0.5, enqueue },
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.status).toBe(200);
    expect(enqueue).not.toHaveBeenCalled();
    expect(deps.deleteObject).toHaveBeenCalledOnce();
  });

  it("runs four jobs while the fifth waits and automatically starts on release (mocked capacity RPC)", async () => {
    vi.useFakeTimers();
    try {
      const slots = new Set<string>();
      const finish: Array<() => void> = [];
      const makeDeps = () => dependencies({
        acquireSlot: async (id) => {
          if (slots.has(id)) return "acquired";
          if (slots.size >= 4) return "waiting";
          slots.add(id); return "acquired";
        },
        releaseSlot: async (id) => { slots.delete(id); },
        generate: () => new Promise((resolve) => { finish.push(() => resolve({ text: '[{"start":"00:00","end":"00:01","text":"Hello"}]' })); }),
      });
      const jobs = Array.from({ length: 5 }, (_,index) => executeTranscriptionJob({ mode: "initial", userId: `user${index}`, jobId: `job${index}` }, makeDeps()));
      await vi.advanceTimersByTimeAsync(0);
      expect(finish).toHaveLength(4); expect(slots.size).toBe(4);
      finish[0](); await vi.advanceTimersByTimeAsync(1000);
      expect(finish).toHaveLength(5); expect(slots.size).toBe(4);
      finish.slice(1).forEach((resolve) => resolve());
      expect((await Promise.all(jobs)).every((response) => response.status === 200)).toBe(true);
      expect(slots.size).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it("discards a late result after cancellation before completion", async () => {
    const deps = dependencies({ isCancelled: vi.fn().mockResolvedValue(true), releaseSlot: vi.fn() });
    const response = await executeTranscriptionJob({ mode: "initial", userId: "user", jobId: "job" }, deps);
    expect(response.body.status).toBe("cancelled");
    expect(deps.complete).not.toHaveBeenCalled();
    expect(deps.releaseSlot).toHaveBeenCalledOnce();
  });

  it("aborts the same invocation's provider request after server cancellation", async () => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      const deps = dependencies({ isCancelled: vi.fn().mockResolvedValue(true), releaseSlot: vi.fn(),
        generate: async (input) => { signal = input.signal; return new Promise((_resolve,reject) => input.signal.addEventListener("abort", () => reject(new DOMException("cancelled","AbortError")), { once: true })); },
      });
      const pending = executeTranscriptionJob({ mode: "initial", userId: "user", jobId: "job" }, deps);
      await vi.advanceTimersByTimeAsync(1000);
      expect(signal?.aborted).toBe(true);
      expect((await pending).body.status).toBe("cancelled");
      expect(deps.complete).not.toHaveBeenCalled();
      expect(deps.fail).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it("times out waiting jobs and releases their slot claim", async () => {
    let now = 0;
    const deps = dependencies({ now: () => now, acquireSlot: async () => "waiting", releaseSlot: vi.fn(), sleep: async (ms) => { now += ms; } });
    const response = await executeTranscriptionJob({ mode: "initial", userId: "user", jobId: "job" }, deps);
    expect(response.body.errorCode).toBe("SLOT_WAIT_TIMEOUT");
    expect(deps.generate).not.toHaveBeenCalled();
    expect(deps.fail).toHaveBeenCalledWith(expect.objectContaining({ errorCode: "SLOT_WAIT_TIMEOUT" }));
    expect(deps.releaseSlot).toHaveBeenCalledOnce();
  });

  it.each(["AUDIO_TOO_LARGE","MEDIA_MISMATCH","AUDIO_TYPE_INVALID"])("terminalizes a rejected uploaded object: %s", async (code) => {
    const deps = dependencies({ claim: vi.fn().mockResolvedValue({ data: { outcome_code: code }, error: null }), rejectUpload: vi.fn() });
    const response = await executeTranscriptionJob({ mode: "initial", userId: "user", jobId: "job" }, deps);
    expect(response.body.errorCode).toBe(code);
    expect(deps.rejectUpload).toHaveBeenCalledWith("user","job",code);
    expect(deps.generate).not.toHaveBeenCalled();
  });

  it.each(["long", "mismatch", "large"])("checks actual uploaded WAV data: %s", async (kind) => {
    const blob = kind === "long" ? pcmWavBlob(241) : kind === "large" ? new Blob([new Uint8Array(16_777_217)]) : pcmWavBlob();
    const deps = dependencies({ download: async () => blob, declaredDuration: async () => kind === "mismatch" ? 0.5 : 1,
      claim: vi.fn().mockResolvedValue({ data: { outcome_code: "CLAIMED", claimed_audio_path: "path", claimed_expected_audio_bytes: blob.size, claimed_model: "gemini-4-hydrogen", claimed_attempt_count: 1 }, error: null }),
    });
    const response = await executeTranscriptionJob({ mode: "initial", userId: "user", jobId: "job" }, deps);
    expect(response.body.errorCode).toBe(kind === "long" ? "VIDEO_TOO_LONG" : kind === "large" ? "AUDIO_TOO_LARGE" : "MEDIA_MISMATCH");
    expect(deps.generate).not.toHaveBeenCalled();
  });

  it("runs a legacy flash claim as Hydrogen and records the model actually used", async () => {
    const deps = dependencies({
      claim: vi.fn().mockResolvedValue({
        data: {
          outcome_code: "CLAIMED",
          claimed_audio_path: "owner/project/job/audio",
          claimed_expected_audio_bytes: pcmWavBlob().size,
          claimed_actual_audio_bytes: pcmWavBlob().size,
          claimed_model: "gemini-3.5-flash",
          claimed_attempt_count: 1,
        },
        error: null,
      }),
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.status).toBe(200);
    expect(deps.generate).toHaveBeenCalledWith(expect.objectContaining({
      model: "gemini-4-hydrogen",
      timeoutMs: 160_000,
    }));
    expect(deps.complete).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        model: "gemini-4-hydrogen",
        providerAttempts: 1,
        fallbackUsed: false,
      }),
    }));
  });

  it("keeps an allow-listed 3.1 Pro claim on 3.1 Pro", async () => {
    const deps = dependencies({
      claim: vi.fn().mockResolvedValue({
        data: {
          outcome_code: "CLAIMED",
          claimed_audio_path: "owner/project/job/audio",
          claimed_expected_audio_bytes: pcmWavBlob().size,
          claimed_actual_audio_bytes: pcmWavBlob().size,
          claimed_model: "gemini-3.1-pro-preview",
          claimed_attempt_count: 1,
        },
        error: null,
      }),
    });
    await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(deps.generate).toHaveBeenCalledWith(expect.objectContaining({
      model: "gemini-3.1-pro-preview",
      timeoutMs: 100_000,
    }));
  });

  it("uses one download, validates, persists, deletes, and acknowledges cleanup", async () => {
    const deps = dependencies();
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      status: "completed",
      cleanupPending: false,
      result: { version: 1, captions: [{ s: 0, e: 0.6, t: "Hello" }] },
    });
    expect(deps.download).toHaveBeenCalledOnce();
    expect(deps.generate).toHaveBeenCalledOnce();
    expect(deps.generate).toHaveBeenCalledWith(expect.objectContaining({
      prompt: expect.stringContaining(
        'start and end as "MM:SS" strings, 1-2 short sentences per item.',
      ),
    }));
    const prompt = vi.mocked(deps.generate).mock.calls[0][0].prompt;
    expect(prompt).toContain(
      "The audio is exactly 1 seconds long. No timestamp may exceed 1 seconds.",
    );
    expect(prompt).not.toContain("exactly 240 seconds");
    expect(deps.complete).toHaveBeenCalledOnce();
    expect(deps.deleteObject).toHaveBeenCalledOnce();
    expect(deps.markCleanupSucceeded).toHaveBeenCalledOnce();
    expect(deps.fail).not.toHaveBeenCalled();
  });

  it("returns HTTP 200 with cleanupPending when deletion fails", async () => {
    const deps = dependencies({
      deleteObject: vi.fn().mockResolvedValue({ error: new Error("private path") }),
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: "completed", cleanupPending: true });
    expect(deps.markCleanupFailed).toHaveBeenCalledOnce();
  });

  it("converts MM:SS and MM:SS.s timestamps before validation", async () => {
    const deps = dependencies({
      generate: vi.fn().mockResolvedValue({
        text: JSON.stringify([
          { start: "00:00", end: "00:00.3", text: "One" },
          { start: "00:00.3", end: "00:01", text: "Two" },
        ]),
      }),
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.body).toMatchObject({
      status: "completed",
      result: {
        captions: [
          { s: 0, e: 0.3, t: "One" },
          { s: 0.3, e: 1, t: "Two" },
        ],
      },
    });
  });

  it("rejects malformed timestamp strings with a content-free reason", async () => {
    const privateTimestamp = "not-a-time private transcript";
    const deps = dependencies({
      generate: vi.fn().mockResolvedValue({
        text: JSON.stringify([
          { start: privateTimestamp, end: "00:00.6", text: "private transcript" },
        ]),
      }),
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({
      errorCode: "RESULT_INVALID",
      stage: "parse",
      reason: "BAD_TIMESTAMP_FORMAT",
      cueIndex: 0,
      cueCount: 1,
    });
    expect(JSON.stringify(response)).not.toContain(privateTimestamp);
    expect(deps.fail).toHaveBeenCalledWith(expect.objectContaining({
      errorCode: "RESULT_INVALID",
    }));
  });

  it("maps MAX_TOKENS to OUTPUT_TRUNCATED without validating partial output", async () => {
    const partialOutput = "private truncated transcript";
    const deps = dependencies({
      generate: vi.fn().mockResolvedValue({
        text: partialOutput,
        finishReason: "MAX_TOKENS",
      }),
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({
      errorCode: "RESULT_INVALID",
      stage: "parse",
      reason: "OUTPUT_TRUNCATED",
    });
    expect(response.body).not.toHaveProperty("cueIndex");
    expect(JSON.stringify(response)).not.toContain(partialOutput);
    expect(deps.complete).not.toHaveBeenCalled();
    expect(deps.fail).toHaveBeenCalledWith(expect.objectContaining({
      errorCode: "RESULT_INVALID",
    }));
  });

  it("replays a completed result without Storage or Gemini", async () => {
    const deps = dependencies({
      claim: vi.fn().mockResolvedValue({
        data: {
          outcome_code: "ALREADY_COMPLETED",
          persisted_result: { version: 1, captions: [] },
          persisted_metadata: { model: "gemini-3.1-pro-preview" },
          persisted_cleanup_pending: true,
        },
        error: null,
      }),
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response).toMatchObject({ status: 200, body: { replayed: true, cleanupPending: true } });
    expect(deps.download).not.toHaveBeenCalled();
    expect(deps.generate).not.toHaveBeenCalled();
  });

  it("fails invalid WAV before Gemini and persists a stable code", async () => {
    const blob = new Blob([new Uint8Array(44)], { type: "audio/wav" });
    const deps = dependencies({
      claim: vi.fn().mockResolvedValue({
        data: {
          outcome_code: "CLAIMED",
          claimed_audio_path: "owner/project/job/audio",
          claimed_expected_audio_bytes: blob.size,
          claimed_model: "gemini-4-hydrogen",
          claimed_attempt_count: 1,
        },
        error: null,
      }),
      download: vi.fn().mockResolvedValue(blob),
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.body).toMatchObject({ errorCode: "AUDIO_INVALID", stage: "download" });
    expect(deps.generate).not.toHaveBeenCalled();
    expect(deps.fail).toHaveBeenCalledWith(expect.objectContaining({ errorCode: "AUDIO_INVALID" }));
  });

  it("classifies a downloaded body-read failure as an audio download failure", async () => {
    const unreadable = pcmWavBlob();
    unreadable.arrayBuffer = vi.fn().mockRejectedValue(
      new Error("https://storage.invalid/signed owner/project/job/audio"),
    );
    const deps = dependencies({ download: vi.fn().mockResolvedValue(unreadable) });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.body).toMatchObject({
      errorCode: "AUDIO_DOWNLOAD_FAILED",
      stage: "download",
    });
    expect(deps.generate).not.toHaveBeenCalled();
    expect(deps.fail).toHaveBeenCalledWith(expect.objectContaining({
      errorCode: "AUDIO_DOWNLOAD_FAILED",
    }));
  });

  it("maps retry denial without exposing a unique violation", async () => {
    const deps = dependencies({
      claim: vi.fn().mockResolvedValue({
        data: { outcome_code: "RETRY_NOT_AVAILABLE" },
        error: null,
      }),
    });
    const response = await executeTranscriptionJob(
      { mode: "retry", userId: "user", jobId: "job" },
      deps,
    );
    expect(response).toEqual({
      status: 409,
      body: { error: "Retry is not available", errorCode: "RETRY_NOT_AVAILABLE" },
    });
  });

  it("never reflects thrown provider text", async () => {
    const secret = "AIza-fake https://example.invalid/signed owner/project/job/audio";
    const deps = dependencies({ generate: vi.fn().mockRejectedValue(new Error(secret)) });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(JSON.stringify(response)).not.toContain(secret);
    expect(response.body).toMatchObject({ errorCode: "PROVIDER_FAILED", stage: "gemini" });
  });

  it("returns content-free validation diagnostics and measured failure timings", async () => {
    let clock = 0;
    const providerText =
      '[{"start":"00:00","end":"00:00.1","text":"private transcript"}]';
    const deps = dependencies({
      now: () => {
        clock += 5;
        return clock;
      },
      generate: vi.fn().mockResolvedValue({ text: providerText }),
    });
    const response = await executeTranscriptionJob(
      { mode: "initial", userId: "user", jobId: "job" },
      deps,
    );
    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({
      errorCode: "RESULT_INVALID",
      stage: "parse",
      reason: "CUE_TOO_SHORT",
      cueIndex: 0,
      cueCount: 1,
      offendingStart: 0,
      offendingEnd: 0.1,
      previousEnd: 0,
      audioDurationSeconds: 1,
      maxEnd: 0.1,
      endPastDurationCount: 0,
      endsNonDecreasing: true,
      stats: {
        model: "gemini-4-hydrogen",
        downloadMs: expect.any(Number),
        geminiMs: expect.any(Number),
        parseMs: expect.any(Number),
        dbWriteMs: expect.any(Number),
        totalMs: expect.any(Number),
      },
    });
    expect(JSON.stringify(response)).not.toContain("private transcript");
  });
});
