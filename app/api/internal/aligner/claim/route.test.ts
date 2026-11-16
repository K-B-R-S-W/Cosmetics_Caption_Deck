import { describe, expect, it, vi } from "vitest";

import { createClaimPost } from "@/app/api/internal/aligner/claim/route";
import type { AlignerConfig } from "@/lib/aligner/config";
import { hashAttemptToken } from "@/lib/aligner/enqueue";
import { signAlignerRequest } from "@/lib/aligner/signing";

const SECRET = "aligner-test-secret-6f2c9d41e8b7a530";
const ENDPOINT = "http://localhost/api/internal/aligner/claim";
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

function request(body: string, secret = SECRET): Request {
  const signed = signAlignerRequest(secret, "POST", new URL(ENDPOINT).pathname, body);
  return new Request(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Aligner-Timestamp": signed.timestamp,
      "X-Aligner-Signature": signed.signature,
    },
    body,
  });
}

const jobRow = {
  outcome_code: "CLAIMED",
  job_id: "11111111-1111-4111-8111-111111111111",
  transcription_job_id: "22222222-2222-4222-8222-222222222222",
  project_id: "33333333-3333-4333-8333-333333333333",
  owner_id: "44444444-4444-4444-8444-444444444444",
  audio_path: "44444444-4444-4444-8444-444444444444/33333333-3333-4333-8333-333333333333/22222222-2222-4222-8222-222222222222/audio",
  audio_duration_seconds: 73.4,
  word_snapshot: [{ id: "c1w1", text: "The" }, { id: "c1w2", text: "Ordinary" }],
  attempt_count: 1,
  lease_seconds: 900,
};

function post(response: unknown, overrides: Partial<Parameters<typeof createClaimPost>[0]> = {}) {
  const rpc = vi.fn().mockResolvedValue({ data: response, error: null });
  const createSignedUrl = vi.fn().mockResolvedValue({ url: "https://signed.example/audio", error: null });
  const report = vi.fn().mockResolvedValue(undefined);
  return {
    rpc,
    createSignedUrl,
    report,
    post: createClaimPost({
      config: () => config,
      rpc,
      createSignedUrl,
      token: () => "attempt-token-value",
      report,
      ...overrides,
    }),
  };
}

describe("POST /api/internal/aligner/claim", () => {
  it("returns an empty queue", async () => {
    const { post: handler } = post([{ outcome_code: "NO_JOB" }]);
    const response = await handler(request('{"workerId":"m1","model":"repo@sha"}'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ job: null });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("returns the contract payload and stores only the token hash", async () => {
    const { post: handler, rpc, createSignedUrl, report } = post([jobRow]);
    const response = await handler(request('{"workerId":"m1","model":"repo@sha"}'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      job: {
        jobId: jobRow.job_id,
        attemptToken: "attempt-token-value",
        leaseSeconds: 900,
        language: "sin",
        audio: {
          url: "https://signed.example/audio",
          durationSeconds: 73.4,
          sampleRate: 16_000,
          channels: 1,
          maxBytes: 52_428_800,
        },
        words: jobRow.word_snapshot,
      },
    });
    expect(rpc).toHaveBeenCalledWith("claim_alignment_job", {
      p_worker_id: "m1",
      p_model: "repo@sha",
      p_token_hash: hashAttemptToken("attempt-token-value"),
      p_lease_seconds: 900,
    });
    expect(createSignedUrl).toHaveBeenCalledWith(jobRow.audio_path, 900);
    expect(JSON.stringify(report.mock.calls)).not.toContain("attempt-token-value");
    expect(JSON.stringify(report.mock.calls)).not.toContain("signed.example");
  });

  it("rejects a bad signature before parsing JSON", async () => {
    const { post: handler, rpc } = post([{ outcome_code: "NO_JOB" }]);
    const response = await handler(request('{"workerId":"m1","model":"repo@sha"}', "wrong-secret"));
    expect(response.status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects an oversized body", async () => {
    const { post: handler } = post([{ outcome_code: "NO_JOB" }]);
    const big = JSON.stringify({ workerId: "m1", model: "x".repeat(1_100_000) });
    const response = await handler(request(big));
    expect(response.status).toBe(413);
  });

  it("reports an unavailable signed URL without leaking it", async () => {
    const { post: handler, rpc, report } = post([jobRow], {
      createSignedUrl: vi.fn().mockResolvedValue({ url: null, error: true }),
    });
    const response = await handler(request('{"workerId":"m1","model":"repo@sha"}'));
    expect(response.status).toBe(503);
    expect(rpc).toHaveBeenCalledWith("fail_alignment_job", expect.objectContaining({
      p_code: "internal",
      p_token_hash: hashAttemptToken("attempt-token-value"),
    }));
    expect(JSON.stringify(report.mock.calls)).not.toContain("attempt-token-value");
  });

  it("returns 503 when the feature is disabled", async () => {
    const { post: handler } = post([{ outcome_code: "NO_JOB" }], { config: () => null });
    const response = await handler(request("{}"));
    expect(response.status).toBe(503);
  });
});
