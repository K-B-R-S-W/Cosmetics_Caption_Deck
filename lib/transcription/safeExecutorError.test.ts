import { afterEach, describe, expect, it, vi } from "vitest";

import {
  safeExecutorError,
  type ExecutorPublicErrorCode,
} from "./safeExecutorError";

const FIXED_CORRELATION_ID = "018f47a7-89ab-7cde-8123-456789abcdef";

describe("safeExecutorError", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each<{
    label: string;
    internalError: unknown;
    forbidden: string;
  }>([
    {
      label: "database message",
      internalError: new Error("duplicate key value violates unique constraint jobs_pkey"),
      forbidden: "jobs_pkey",
    },
    {
      label: "SDK message",
      internalError: new Error("GoogleGenAI SDK rejected generateContent"),
      forbidden: "generateContent",
    },
    {
      label: "URL message",
      internalError: new Error("download failed at https://storage.example.test/private.wav"),
      forbidden: "storage.example.test",
    },
    {
      label: "non-Error throw",
      internalError: "thrown database details",
      forbidden: "database details",
    },
  ])("does not expose a $label", ({ internalError, forbidden }) => {
    const logSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = safeExecutorError(
      "EXECUTOR_EXECUTION_FAILED",
      internalError,
      FIXED_CORRELATION_ID
    );

    expect(response).toEqual({
      error: "Executor request failed",
      errorCode: "EXECUTOR_EXECUTION_FAILED",
      correlationId: FIXED_CORRELATION_ID,
    });
    expect(JSON.stringify(response)).not.toContain(forbidden);
    expect(JSON.stringify(logSpy.mock.calls)).not.toContain(forbidden);
  });

  it("keeps a fake key, signed URL, and object path out of responses and logs", () => {
    const fakeKey = `AIza${"x".repeat(35)}`;
    const fakeSignedUrl =
      "https://project.supabase.co/storage/v1/object/sign/transcription-audio/user/job/audio.wav?token=fake-jwt";
    const objectPath = "user/job/audio.wav";
    const logSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = safeExecutorError(
      "EXECUTOR_JOB_CLAIM_FAILED",
      new Error(`SDK failed with ${fakeKey} at ${fakeSignedUrl}; object ${objectPath}`),
      FIXED_CORRELATION_ID
    );
    const serializedResponse = JSON.stringify(response);
    const serializedLogs = JSON.stringify(logSpy.mock.calls);

    for (const forbidden of [fakeKey, fakeSignedUrl, objectPath, "fake-jwt"]) {
      expect(serializedResponse).not.toContain(forbidden);
      expect(serializedLogs).not.toContain(forbidden);
    }
  });

  it.each<ExecutorPublicErrorCode>([
    "EXECUTOR_JOB_CLAIM_FAILED",
    "EXECUTOR_EXECUTION_FAILED",
  ])("returns stable public code %s with a generated correlation ID", (errorCode) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = safeExecutorError(errorCode, new TypeError("internal"));

    expect(response.errorCode).toBe(errorCode);
    expect(response.correlationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
  });
});
