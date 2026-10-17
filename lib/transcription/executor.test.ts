import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  executeTranscriptionJob,
  type ExecutorDependencies,
} from "./executor";

function pcmWavBlob(): Blob {
  const dataLength = 32_000;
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
        claimed_model: "gemini-3.1-pro-preview",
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
          claimed_model: "gemini-3.1-pro-preview",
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
        model: "gemini-3.1-pro-preview",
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
