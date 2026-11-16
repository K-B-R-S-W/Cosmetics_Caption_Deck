import { describe, expect, it, vi } from "vitest";

import { createFailPost } from "@/app/api/internal/aligner/fail/route";
import type { AlignerConfig } from "@/lib/aligner/config";
import { hashAttemptToken } from "@/lib/aligner/enqueue";
import { signAlignerRequest } from "@/lib/aligner/signing";

const SECRET = "aligner-test-secret-6f2c9d41e8b7a530";
const ENDPOINT = "http://localhost/api/internal/aligner/fail";
const JOB = "11111111-1111-4111-8111-111111111111";
const config: AlignerConfig = {
  sharedSecret: SECRET,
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

function raw(code = "audio_invalid"): string {
  return JSON.stringify({
    jobId: JOB,
    attemptToken: "attempt-token",
    code,
    message: "audio is invalid",
  });
}

function request(body: string, secret = SECRET): Request {
  const signed = signAlignerRequest(secret, "POST", new URL(ENDPOINT).pathname, body);
  return new Request(ENDPOINT, {
    method: "POST",
    headers: {
      "X-Aligner-Timestamp": signed.timestamp,
      "X-Aligner-Signature": signed.signature,
    },
    body,
  });
}

function post(outcome: string) {
  const rpc = vi.fn().mockResolvedValue({ data: outcome, error: null });
  const report = vi.fn().mockResolvedValue(undefined);
  return {
    rpc,
    report,
    handler: createFailPost({ config: () => config, rpc, report }),
  };
}

describe("POST /api/internal/aligner/fail", () => {
  it("accepts a retryable failure", async () => {
    const { handler, rpc } = post("RETRY");
    const response = await handler(request(raw("timeout")));
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("fail_alignment_job", {
      p_job_id: JOB,
      p_token_hash: hashAttemptToken("attempt-token"),
      p_code: "timeout",
      p_message: "audio is invalid",
    });
  });

  it("maps gone and stale outcomes", async () => {
    const gone = await post("GONE").handler(request(raw()));
    expect(gone.status).toBe(410);
    const stale = await post("STALE").handler(request(raw()));
    expect(stale.status).toBe(409);
  });

  it("rejects an unknown code and a bad signature", async () => {
    const { handler, rpc } = post("FAILED");
    expect((await handler(request(raw("made_up")))).status).toBe(422);
    expect((await handler(request(raw(), "wrong"))).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reports oom and timeout without body data", async () => {
    const oom = post("FAILED");
    await oom.handler(request(raw("oom")));
    expect(oom.report).toHaveBeenCalledWith("aligner_oom", { code: "OOM" });
    expect(JSON.stringify(oom.report.mock.calls)).not.toContain("attempt-token");
  });
});
