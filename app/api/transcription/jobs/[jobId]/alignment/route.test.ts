import { describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";

import { createAlignmentStatusGet } from "@/app/api/transcription/jobs/[jobId]/alignment/route";
import type { AlignerConfig } from "@/lib/aligner/config";

const JOB = "11111111-1111-4111-8111-111111111111";
const config: AlignerConfig = {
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
};
const verify = async () => ({ id: "owner-1" }) as User;

function request(): Request {
  return new Request(`http://localhost/api/transcription/jobs/${JOB}/alignment`);
}

function context() {
  return { params: Promise.resolve({ jobId: JOB }) };
}

describe("GET /api/transcription/jobs/[jobId]/alignment", () => {
  it("returns queued and schedules a restart when due", async () => {
    const getStatus = vi.fn().mockResolvedValue({
      data: [{ state: "queued", restart_due: true }],
      error: null,
    });
    const startMachine = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const schedule = vi.fn((task: () => void | Promise<void>) => void task());
    const handler = createAlignmentStatusGet({
      verify,
      getStatus,
      config: () => config,
      startMachine,
      schedule,
    });

    const response = await handler(request(), context());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: "queued" });
    expect(getStatus).toHaveBeenCalledWith(JOB, "owner-1");
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(startMachine).toHaveBeenCalledWith({
      app: "caption-deck-aligner",
      machineId: "machine-1",
      token: "fly-token-value",
      timeoutMs: 2_000,
    });
  });

  it("waits for the scheduled Fly request and reports a safe start failure", async () => {
    let task: (() => void | Promise<void>) | undefined;
    let resolveStart: (value: { ok: boolean; status: number | null; reason?: "timeout" }) => void = () => undefined;
    const startMachine = vi.fn(() => new Promise<{ ok: boolean; status: number | null; reason?: "timeout" }>((resolve) => {
      resolveStart = resolve;
    }));
    const report = vi.fn().mockResolvedValue(undefined);
    const handler = createAlignmentStatusGet({
      verify,
      getStatus: async () => ({ data: [{ state: "queued", restart_due: true }], error: null }),
      config: () => config,
      startMachine,
      schedule: (scheduled) => {
        task = scheduled;
      },
      report,
    });

    await handler(request(), context());
    expect(task).toBeTypeOf("function");
    let settled = false;
    const pending = Promise.resolve(task!()).then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    resolveStart({ ok: false, status: null, reason: "timeout" });
    await pending;
    expect(settled).toBe(true);
    expect(report).toHaveBeenCalledWith("aligner_start_failed", {
      code: "TIMEOUT",
      stage: "status",
    });
    const reported = JSON.stringify(report.mock.calls);
    expect(reported).not.toContain("fly-token-value");
    expect(reported).not.toContain("caption-deck-aligner");
    expect(reported).not.toContain("machine-1");
  });

  it("returns completed words and does not restart", async () => {
    const words = [{ id: "c1w1", start: 0, end: 1 }];
    const schedule = vi.fn();
    const handler = createAlignmentStatusGet({
      verify,
      getStatus: async () => ({ data: [{ state: "completed", words }], error: null }),
      config: () => config,
      startMachine: vi.fn(),
      schedule,
    });
    const response = await handler(request(), context());
    expect(await response.json()).toEqual({ state: "completed", words });
    expect(schedule).not.toHaveBeenCalled();
  });

  it("returns none without a row", async () => {
    const handler = createAlignmentStatusGet({
      verify,
      getStatus: async () => ({ data: null, error: null }),
      config: () => config,
      startMachine: vi.fn(),
      schedule: vi.fn(),
    });
    expect(await (await handler(request(), context())).json()).toEqual({ state: "none" });
  });

  it("does not start when the flag is off", async () => {
    const schedule = vi.fn();
    const handler = createAlignmentStatusGet({
      verify,
      getStatus: async () => ({ data: [{ state: "queued", restart_due: true }], error: null }),
      config: () => null,
      startMachine: vi.fn(),
      schedule,
    });
    await handler(request(), context());
    expect(schedule).not.toHaveBeenCalled();
  });

  it("rejects a malformed job id", async () => {
    const getStatus = vi.fn();
    const handler = createAlignmentStatusGet({
      verify,
      getStatus,
      config: () => config,
      startMachine: vi.fn(),
      schedule: vi.fn(),
    });
    const response = await handler(request(), { params: Promise.resolve({ jobId: "nope" }) });
    expect(response.status).toBe(404);
    expect(getStatus).not.toHaveBeenCalled();
  });

  it("does not expose database errors", async () => {
    const handler = createAlignmentStatusGet({
      verify,
      getStatus: async () => ({ data: null, error: new Error("private value") }),
      config: () => config,
      startMachine: vi.fn(),
      schedule: vi.fn(),
    });
    const response = await handler(request(), context());
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("private value");
  });
});
