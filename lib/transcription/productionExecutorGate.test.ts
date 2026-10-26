import { describe, expect, it } from "vitest";

import {
  getPreviewEnvironmentProbeFailure,
  getProductionExecutorPreflightFailure,
  getVercelExecutionRegions,
  isProductionExecutorGateEnabled,
} from "./productionExecutorGate";

describe("production executor gate opt-in", () => {
  it("requires both flags to be exactly 1", () => {
    expect(isProductionExecutorGateEnabled({
      RUN_LIVE_DB_TESTS: "1",
      RUN_EXECUTOR_GATE: "1",
    })).toBe(true);
    for (const environment of [
      {},
      { RUN_LIVE_DB_TESTS: "1" },
      { RUN_EXECUTOR_GATE: "1" },
      { RUN_LIVE_DB_TESTS: "true", RUN_EXECUTOR_GATE: "1" },
      { RUN_LIVE_DB_TESTS: "1", RUN_EXECUTOR_GATE: "true" },
    ]) {
      expect(isProductionExecutorGateEnabled(environment)).toBe(false);
    }
  });
});

describe("production executor preflight", () => {
  it("accepts only the structured unauthenticated finalize response", () => {
    expect(getProductionExecutorPreflightFailure({
      status: 401,
      body: JSON.stringify({ errorCode: "AUTH_REQUIRED" }),
      contentType: "application/json",
    })).toBeNull();
    expect(getProductionExecutorPreflightFailure({
      status: 401,
      body: JSON.stringify({ errorCode: "OTHER" }),
    })).toContain("bypass secret was rejected");
  });

  it.each([
    [403, "sensitive-403-body", "Production deployment"],
    [404, "sensitive-404-body", "not deployed"],
  ])("maps HTTP %i to a secret-free diagnosis", (status, body, expected) => {
    const message = getProductionExecutorPreflightFailure({ status, body });
    expect(message).toContain(expected);
    expect(message).not.toContain(body);
  });

  it("maps HTML to a deployment-protection diagnosis", () => {
    expect(getProductionExecutorPreflightFailure({
      status: 200,
      body: "<!doctype html><title>Authentication Required</title>",
      contentType: "text/html",
    })).toContain("Deployment Protection returned HTML");
  });

  it("never echoes an unexpected response body", () => {
    const secret = "secret-response-body";
    const message = getProductionExecutorPreflightFailure({ status: 502, body: secret });
    expect(message).toBe("Production executor preflight failed: unexpected HTTP 502.");
    expect(message).not.toContain(secret);
  });
});

describe("Preview environment probe", () => {
  it("accepts the closed non-production spike response", () => {
    expect(getPreviewEnvironmentProbeFailure({
      status: 410,
      body: JSON.stringify({ errorCode: "SPIKE_EXECUTOR_DISABLED", error: "Use the authenticated transcription flow." }),
      contentType: "application/json",
    })).toBeNull();
  });

  it("accepts Preview-only spike authentication outcomes", () => {
    expect(getPreviewEnvironmentProbeFailure({ status: 401, body: "unauthorized" })).toBeNull();
    expect(getPreviewEnvironmentProbeFailure({ status: 500, body: "not configured" })).toBeNull();
  });

  it("refuses a Production deployment and diagnoses protection or missing routes", () => {
    expect(getPreviewEnvironmentProbeFailure({ status: 403, body: "disabled" }))
      .toBe("Executor gate refused to run: PREVIEW_URL resolves to a Production deployment.");
    expect(getPreviewEnvironmentProbeFailure({ status: 404, body: "missing" }))
      .toContain("not deployed");
    expect(getPreviewEnvironmentProbeFailure({
      status: 401,
      body: "<html>protected</html>",
      contentType: "text/html",
    })).toContain("Deployment Protection");
    expect(getPreviewEnvironmentProbeFailure({
      status: 410,
      body: "<html>protected</html>",
      contentType: "text/html",
    })).toContain("Deployment Protection");
  });

  it("retains the diagnosis for other unexpected statuses", () => {
    expect(getPreviewEnvironmentProbeFailure({ status: 502, body: "private response" }))
      .toBe("Preview environment probe failed: unexpected HTTP 502.");
  });

  it("separates edge and function regions", () => {
    expect(getVercelExecutionRegions("sin1::bom1::request-id")).toEqual({
      edgeRegion: "sin1",
      functionRegion: "bom1",
    });
  });
});
