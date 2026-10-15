import { describe, expect, it } from "vitest";
import {
  getExecutorPreflightFailure,
  getVercelRegions,
  sanitizeExecutorResponseBody,
} from "./executorGatePreflight";

describe("getExecutorPreflightFailure", () => {
  it("accepts only the expected missing-job claim response", () => {
    expect(
      getExecutorPreflightFailure({
        status: 409,
        body: JSON.stringify({ errorCode: "EXECUTOR_JOB_CLAIM_FAILED" }),
        contentType: "application/json",
      }),
    ).toBeNull();
    expect(
      getExecutorPreflightFailure({
        status: 409,
        body: JSON.stringify({ errorCode: "OTHER" }),
      }),
    ).toContain("without errorCode EXECUTOR_JOB_CLAIM_FAILED");
  });

  it.each([
    [
      401,
      JSON.stringify({ error: "Unauthorized: Missing or invalid SPIKE_SECRET" }),
      "SPIKE_SECRET does not match",
    ],
    [
      500,
      JSON.stringify({ error: "Server misconfiguration: SPIKE_SECRET is not configured" }),
      "lacks SPIKE_SECRET",
    ],
    [403, JSON.stringify({ error: "disabled" }), "Production deployment"],
    [404, JSON.stringify({ error: "not found" }), "wrong or the executor route is not deployed"],
  ])("maps HTTP %i to a specific safe diagnosis", (status, body, expected) => {
    expect(getExecutorPreflightFailure({ status, body })).toContain(expected);
  });

  it("classifies HTML and non-executor HTTP 401 responses as protection failures", () => {
    expect(
      getExecutorPreflightFailure({
        status: 200,
        body: "<!doctype html><title>Authentication Required</title>",
        contentType: "text/html; charset=utf-8",
      }),
    ).toContain("deployment protection");
    expect(
      getExecutorPreflightFailure({ status: 401, body: "Authentication Required" }),
    ).toContain("Vercel returned HTTP 401");
  });

  it("does not echo response bodies in unexpected-status messages", () => {
    const secret = "fake-secret-must-not-appear";
    const message = getExecutorPreflightFailure({ status: 502, body: secret });
    expect(message).toBe("Executor preflight failed: unexpected HTTP 502.");
    expect(message).not.toContain(secret);
  });
});

describe("executor gate reporting helpers", () => {
  it("removes URLs and truncates response bodies to 300 characters", () => {
    const sanitized = sanitizeExecutorResponseBody(
      `failure at https://example.test/private?token=secret ${"x".repeat(400)}`,
    );
    expect(sanitized).not.toContain("https://");
    expect(sanitized).not.toContain("token=secret");
    expect(sanitized.length).toBe(300);
  });

  it("reports edge and function regions from x-vercel-id separately", () => {
    expect(getVercelRegions("sin1::iad1::request-id")).toEqual({
      edgeRegion: "sin1",
      functionRegion: "iad1",
    });
    expect(getVercelRegions(null)).toEqual({
      edgeRegion: "unknown",
      functionRegion: "unknown",
    });
  });
});
