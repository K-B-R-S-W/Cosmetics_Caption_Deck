import type { User } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { AuthenticationRequiredError } from "@/lib/auth/session";
import { createJobStatusGet } from "../route";
import { createRetryPost } from "../retry/route";
import { createFinalizePost } from "./route";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const JOB_ID = "22222222-2222-4222-8222-222222222222";
const verifiedUser = { id: USER_ID } as User;
const context = { params: Promise.resolve({ jobId: JOB_ID }) };

function post(body?: string) {
  return new Request(`http://localhost/api/transcription/jobs/${JOB_ID}/finalize`, {
    method: "POST",
    ...(body === undefined ? {} : { body }),
  });
}

describe("production transcription job routes", () => {
  it("denies a signed-out finalize before executor, Gemini, or Storage work", async () => {
    const execute = vi.fn();
    const handler = createFinalizePost({
      verify: async () => { throw new AuthenticationRequiredError(); },
      execute,
    });
    const response = await handler(post(), context);
    expect(response.status).toBe(401);
    expect(execute).not.toHaveBeenCalled();
  });

  it("runs finalize for the verified owner and preserves safe responses", async () => {
    const execute = vi.fn().mockResolvedValue({
      status: 200,
      body: { success: true, status: "completed", cleanupPending: true },
    });
    const response = await createFinalizePost({
      verify: async () => verifiedUser,
      execute,
    })(post(), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(execute).toHaveBeenCalledWith(USER_ID, JOB_ID);
    await expect(response.json()).resolves.toMatchObject({
      status: "completed",
      cleanupPending: true,
    });
  });

  it("schedules one Fly start after an enqueued job without changing the response", async () => {
    const execute = vi.fn().mockResolvedValue({
      status: 200,
      body: {
        success: true,
        status: "completed",
        cleanupPending: true,
        alignmentEnqueued: true,
        alignmentStart: true,
      },
    });
    const startMachine = vi.fn().mockResolvedValue({ ok: false, status: null, reason: "timeout" });
    const schedule = vi.fn((task: () => void | Promise<void>) => void task());
    const response = await createFinalizePost({
      verify: async () => verifiedUser,
      execute,
      schedule,
      startMachine,
      config: () => ({
        sharedSecret: "secret",
        flyApiToken: "fly-token-value",
        flyApp: "caption-deck-aligner",
        flyMachineId: "machine-1",
        startTimeoutMs: 2_000,
        maxStartAttempts: 3,
        leaseSeconds: 900,
        deadlineSec: 1_800,
        restartMinIntervalSec: 60,
        maxAudioSec: 300,
      }),
    })(post(), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "completed", cleanupPending: true });
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(startMachine).toHaveBeenCalledWith({
      app: "caption-deck-aligner",
      machineId: "machine-1",
      token: "fly-token-value",
      timeoutMs: 2_000,
    });
  });

  it("returns a scheduled promise that waits for the Fly request and reports failures without secrets", async () => {
    let task: (() => void | Promise<void>) | undefined;
    let resolveStart: (value: { ok: boolean; status: number | null; reason?: "http" }) => void = () => undefined;
    const startMachine = vi.fn(() => new Promise<{ ok: boolean; status: number | null; reason?: "http" }>((resolve) => {
      resolveStart = resolve;
    }));
    const report = vi.fn().mockResolvedValue(undefined);
    const schedule = vi.fn((scheduled: () => void | Promise<void>) => {
      task = scheduled;
    });
    const handler = createFinalizePost({
      verify: async () => verifiedUser,
      execute: async () => ({
        status: 200,
        body: {
          success: true,
          status: "completed",
          cleanupPending: true,
          alignmentEnqueued: true,
          alignmentStart: true,
        },
      }),
      schedule,
      startMachine,
      report,
      config: () => ({
        sharedSecret: "secret",
        flyApiToken: "fly-token-value",
        flyApp: "caption-deck-aligner",
        flyMachineId: "machine-1",
        startTimeoutMs: 8_000,
        maxStartAttempts: 3,
        leaseSeconds: 900,
        deadlineSec: 1_800,
        restartMinIntervalSec: 60,
        maxAudioSec: 300,
      }),
    });
    expect((await handler(post(), context)).status).toBe(200);
    expect(task).toBeTypeOf("function");

    let settled = false;
    const pending = Promise.resolve(task!()).then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    resolveStart({ ok: false, status: 503, reason: "http" });
    await pending;
    expect(settled).toBe(true);
    expect(report).toHaveBeenCalledWith("aligner_start_failed", {
      code: "HTTP_503",
      stage: "finalize",
    });
    const reported = JSON.stringify(report.mock.calls);
    expect(reported).not.toContain("fly-token-value");
    expect(reported).not.toContain("caption-deck-aligner");
    expect(reported).not.toContain("machine-1");
    expect(reported).not.toContain("https://");
  });

  it("does not report a successful scheduled start", async () => {
    let task: (() => void | Promise<void>) | undefined;
    const report = vi.fn().mockResolvedValue(undefined);
    const handler = createFinalizePost({
      verify: async () => verifiedUser,
      execute: async () => ({
        status: 200,
        body: { success: true, status: "completed", alignmentEnqueued: true, alignmentStart: true },
      }),
      schedule: (scheduled) => {
        task = scheduled;
      },
      startMachine: vi.fn().mockResolvedValue({ ok: true, status: 200 }),
      report,
      config: () => ({
        sharedSecret: "secret",
        flyApiToken: "fly-token-value",
        flyApp: "caption-deck-aligner",
        flyMachineId: "machine-1",
        startTimeoutMs: 8_000,
        maxStartAttempts: 3,
        leaseSeconds: 900,
        deadlineSec: 1_800,
        restartMinIntervalSec: 60,
        maxAudioSec: 300,
      }),
    });
    await handler(post(), context);
    await task!();
    expect(report).not.toHaveBeenCalled();
  });

  it("does not schedule a start when the feature is disabled", async () => {
    const schedule = vi.fn();
    const response = await createFinalizePost({
      verify: async () => verifiedUser,
      execute: async () => ({
        status: 200,
        body: { success: true, status: "completed", alignmentEnqueued: true, alignmentStart: true },
      }),
      schedule,
      startMachine: vi.fn(),
      config: () => null,
    })(post(), context);
    expect(response.status).toBe(200);
    expect(schedule).not.toHaveBeenCalled();
  });

  it("rejects malformed IDs and every client-supplied body before execution", async () => {
    const execute = vi.fn();
    const handler = createFinalizePost({
      verify: async () => verifiedUser,
      execute,
    });
    const badId = await handler(post(), {
      params: Promise.resolve({ jobId: "not-a-job" }),
    });
    const suppliedPath = await handler(post(JSON.stringify({
      path: "foreign/project/job/audio",
    })), context);
    expect(badId.status).toBe(422);
    expect(suppliedPath.status).toBe(422);
    expect(execute).not.toHaveBeenCalled();
  });

  it("uses the retry executor and returns RETRY_NOT_AVAILABLE verbatim", async () => {
    const execute = vi.fn().mockResolvedValue({
      status: 409,
      body: { error: "Retry is not available", errorCode: "RETRY_NOT_AVAILABLE" },
    });
    const response = await createRetryPost({
      verify: async () => verifiedUser,
      execute,
    })(post(), context);
    expect(execute).toHaveBeenCalledWith(USER_ID, JOB_ID);
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      errorCode: "RETRY_NOT_AVAILABLE",
    });
  });

  it("returns the same 404 for a foreign or missing job status", async () => {
    const loadStatus = vi.fn().mockResolvedValue({ data: null, error: null });
    const response = await createJobStatusGet({
      verify: async () => verifiedUser,
      loadStatus,
    })(new Request(`http://localhost/api/transcription/jobs/${JOB_ID}`), context);
    expect(loadStatus).toHaveBeenCalledWith(USER_ID, JOB_ID);
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Job not found",
      errorCode: "JOB_NOT_FOUND",
    });
  });

  it.each([
    {
      name: "available",
      job: {
        status: "failed",
        attempt_count: 1,
        retry_available_until: "2026-10-15T12:01:00.000Z",
        cleanup_pending: true,
      },
      expected: true,
    },
    {
      name: "window passed",
      job: {
        status: "timed_out",
        attempt_count: 1,
        retry_available_until: "2026-10-15T11:59:59.999Z",
        cleanup_pending: true,
      },
      expected: false,
    },
    {
      name: "attempt 2",
      job: {
        status: "failed",
        attempt_count: 2,
        retry_available_until: "2026-10-15T12:01:00.000Z",
        cleanup_pending: true,
      },
      expected: false,
    },
    {
      name: "completed job",
      job: {
        status: "completed",
        attempt_count: 1,
        retry_available_until: "2026-10-15T12:01:00.000Z",
        cleanup_pending: true,
      },
      expected: false,
    },
  ])("computes retryAvailable for $name using server time", async ({ job, expected }) => {
    const response = await createJobStatusGet({
      verify: async () => verifiedUser,
      loadStatus: async () => ({ data: job, error: null }),
      now: () => Date.parse("2026-10-15T12:00:00.000Z"),
    })(new Request(`http://localhost/api/transcription/jobs/${JOB_ID}`), context);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      job: { ...job, retryAvailable: expected },
    });
  });

  it("does not expose a database error from status loading", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const secret = "postgres://secret@db.invalid/path";
    const response = await createJobStatusGet({
      verify: async () => verifiedUser,
      loadStatus: async () => ({ data: null, error: new Error(secret) }),
    })(new Request(`http://localhost/api/transcription/jobs/${JOB_ID}`), context);
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(text).not.toContain(secret);

    const thrown = await createJobStatusGet({
      verify: async () => verifiedUser,
      loadStatus: async () => { throw new Error(secret); },
    })(new Request(`http://localhost/api/transcription/jobs/${JOB_ID}`), context);
    expect(thrown.status).toBe(500);
    expect(await thrown.text()).not.toContain(secret);
  });
});
