import { describe, expect, it, vi } from "vitest";

import { createCompletePost } from "@/app/api/internal/aligner/complete/route";
import type { AlignerConfig } from "@/lib/aligner/config";
import { hashAttemptToken } from "@/lib/aligner/enqueue";
import { signAlignerRequest } from "@/lib/aligner/signing";

const SECRET = "aligner-test-secret-6f2c9d41e8b7a530";
const ENDPOINT = "http://localhost/api/internal/aligner/complete";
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
const context = {
  outcome_code: "FOUND",
  status: "claimed",
  audio_duration_seconds: 10,
  word_snapshot: [{ id: "c1w1", text: "The" }, { id: "c1w2", text: "end" }],
};

function body(words: unknown, token = "attempt-token") {
  return JSON.stringify({ jobId: JOB, attemptToken: token, words, metrics: { audioSec: 10 } });
}

function request(raw: string, secret = SECRET): Request {
  const signed = signAlignerRequest(secret, "POST", new URL(ENDPOINT).pathname, raw);
  return new Request(ENDPOINT, {
    method: "POST",
    headers: {
      "X-Aligner-Timestamp": signed.timestamp,
      "X-Aligner-Signature": signed.signature,
    },
    body: raw,
  });
}

function post(completeOutcome: string, contextRow: unknown = context) {
  const rpc = vi.fn(async (name: string) => {
    if (name === "get_alignment_job_context") return { data: [contextRow], error: null };
    if (name === "complete_alignment_job") return { data: completeOutcome, error: null };
    if (name === "fail_alignment_job") return { data: "FAILED", error: null };
    return { data: null, error: null };
  });
  const report = vi.fn().mockResolvedValue(undefined);
  return {
    rpc,
    report,
    handler: createCompletePost({ config: () => config, rpc, report }),
  };
}

describe("POST /api/internal/aligner/complete", () => {
  it("accepts and clamps a valid result", async () => {
    const { handler, rpc } = post("COMPLETED");
    const raw = body([
      { id: "c1w1", start: 0.1, end: 0.4 },
      { id: "c1w2", start: 0.4, end: 10.04 },
    ]);
    const response = await handler(request(raw));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("complete_alignment_job", expect.objectContaining({
      p_job_id: JOB,
      p_token_hash: hashAttemptToken("attempt-token"),
      p_result_words: [
        { id: "c1w1", start: 0.1, end: 0.4 },
        { id: "c1w2", start: 0.4, end: 10 },
      ],
    }));
  });

  it("rejects a bad signature", async () => {
    const { handler, rpc } = post("COMPLETED");
    const response = await handler(request(body([]), "wrong"));
    expect(response.status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps a stale attempt to 409", async () => {
    const { handler } = post("STALE");
    const response = await handler(request(body([
      { id: "c1w1", start: 0, end: 0.4 },
      { id: "c1w2", start: 0.4, end: 1 },
    ])));
    expect(response.status).toBe(409);
  });

  it("maps a deleted project to 410", async () => {
    const { handler } = post("GONE");
    const response = await handler(request(body([
      { id: "c1w1", start: 0, end: 0.4 },
      { id: "c1w2", start: 0.4, end: 1 },
    ])));
    expect(response.status).toBe(410);
  });

  it("records validation_failed for an invalid id list", async () => {
    const { handler, rpc, report } = post("COMPLETED");
    const raw = body([{ id: "wrong", start: 0, end: 1 }]);
    const response = await handler(request(raw));
    expect(response.status).toBe(422);
    expect(rpc).toHaveBeenCalledWith("fail_alignment_job", expect.objectContaining({
      p_code: "validation_failed",
      p_token_hash: hashAttemptToken("attempt-token"),
    }));
    expect(JSON.stringify(report.mock.calls)).not.toContain("attempt-token");
    expect(JSON.stringify(report.mock.calls)).not.toContain('"The"');
  });

  it.each([
    [{ id: "c1w1", start: Number.NaN, end: 1 }, { id: "c1w2", start: 1, end: 2 }],
    [{ id: "c1w1", start: -1, end: 1 }, { id: "c1w2", start: 1, end: 2 }],
    [{ id: "c1w1", start: 2, end: 1 }, { id: "c1w2", start: 2, end: 3 }],
    [{ id: "c1w1", start: 2, end: 3 }, { id: "c1w2", start: 1, end: 2 }],
    [{ id: "c1w1", start: 0, end: 11 }],
  ] as Array<[unknown]>)("rejects invalid timing %#", async (words) => {
    const { handler, rpc } = post("COMPLETED");
    const response = await handler(request(body(words)));
    expect(response.status).toBe(422);
    expect(rpc).toHaveBeenCalledWith("fail_alignment_job", expect.objectContaining({
      p_code: "validation_failed",
    }));
  });

  it("treats a repeat complete as idempotent success", async () => {
    const { handler } = post("COMPLETED", { ...context, status: "completed" });
    const raw = body([
      { id: "c1w1", start: 0, end: 0.4 },
      { id: "c1w2", start: 0.4, end: 1 },
    ]);
    const first = await handler(request(raw));
    const second = await handler(request(raw));
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
  });
});
