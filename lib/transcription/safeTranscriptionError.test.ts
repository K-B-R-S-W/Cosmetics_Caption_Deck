import { afterEach, describe, expect, it, vi } from "vitest";

import {
  extractSafeUpstreamStatus,
  safeTranscriptionError,
  type TranscriptionValidationDiagnostics,
} from "./safeTranscriptionError";

afterEach(() => vi.restoreAllMocks());

describe("safeTranscriptionError", () => {
  it("keeps raw credentials, URLs and paths out of response and logs", () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const secret = "AIza-fake-key";
    const url = "https://example.invalid/signed?token=secret";
    const path = "user/project/job/audio";
    const error = Object.assign(new Error(`${secret} ${url} ${path}`), { status: 503 });
    const safe = safeTranscriptionError("PROVIDER_FAILED", "gemini", error, "correlation");
    const serialized = JSON.stringify([safe, logger.mock.calls]);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain(url);
    expect(serialized).not.toContain(path);
    expect(safe).toMatchObject({
      errorCode: "PROVIDER_FAILED",
      stage: "gemini",
      upstreamStatus: 503,
      correlationId: "correlation",
    });
  });

  it("does not trust an Error name as log vocabulary", () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = new Error("hidden");
    error.name = "https://example.invalid/private/object";
    safeTranscriptionError("PROVIDER_FAILED", "gemini", error, "correlation");
    expect(JSON.stringify(logger.mock.calls)).not.toContain(error.name);
  });

  it.each([99, 600, "23505", "503x", "https://example.invalid"])(
    "drops invalid upstream status %s",
    (status) => expect(extractSafeUpstreamStatus({ status })).toBeUndefined(),
  );

  it.each([404, "503"])("keeps valid HTTP status %s", (status) => {
    expect(extractSafeUpstreamStatus({ status })).toBe(Number(status));
  });

  it("includes only allowlisted result-validation diagnostics", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const safe = safeTranscriptionError(
      "RESULT_INVALID",
      "parse",
      new Error("private transcript text"),
      "correlation",
      {
        reason: "OVERLAP",
        cueIndex: 3,
        cueCount: 8,
        offendingStart: 12.3,
        offendingEnd: 14.5,
        previousEnd: 13.4,
        audioDurationSeconds: 240,
        maxEnd: 241.2,
        endPastDurationCount: 2,
        endsNonDecreasing: false,
      },
    );
    expect(safe).toMatchObject({
      reason: "OVERLAP",
      cueIndex: 3,
      cueCount: 8,
      offendingStart: 12.3,
      offendingEnd: 14.5,
      previousEnd: 13.4,
      audioDurationSeconds: 240,
      maxEnd: 241.2,
      endPastDurationCount: 2,
      endsNonDecreasing: false,
    });
    expect(JSON.stringify(safe)).not.toContain("private transcript text");
  });

  it.each(["BAD_TIMESTAMP_FORMAT", "OUTPUT_TRUNCATED"] as const)(
    "allows only the exact content-free reason %s",
    (reason) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      expect(safeTranscriptionError(
        "RESULT_INVALID",
        "parse",
        null,
        "correlation",
        { reason },
      )).toMatchObject({ reason });

      const privateText = `${reason}: private transcript content`;
      const rejected = safeTranscriptionError(
        "RESULT_INVALID",
        "parse",
        null,
        "correlation",
        { reason: privateText },
      );
      expect(rejected).not.toHaveProperty("reason");
      expect(JSON.stringify(rejected)).not.toContain(privateText);
    },
  );

  it("drops arbitrary validation strings and diagnostics on other errors", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const arbitrary = safeTranscriptionError(
      "RESULT_INVALID",
      "parse",
      null,
      "correlation",
      {
        reason: "raw provider output https://example.invalid/private",
        cueIndex: "first",
        cueCount: -1,
        offendingStart: "12.3",
        offendingEnd: Number.POSITIVE_INFINITY,
        previousEnd: -1,
        audioDurationSeconds: Number.NaN,
        maxEnd: "241.2",
        endPastDurationCount: -2,
        endsNonDecreasing: "false",
        transcript: "must not pass",
      } as TranscriptionValidationDiagnostics & { transcript: string },
    );
    for (const key of [
      "reason",
      "cueIndex",
      "cueCount",
      "offendingStart",
      "offendingEnd",
      "previousEnd",
      "audioDurationSeconds",
      "maxEnd",
      "endPastDurationCount",
      "endsNonDecreasing",
      "transcript",
    ]) {
      expect(arbitrary).not.toHaveProperty(key);
    }

    const wrongCode = safeTranscriptionError(
      "PROVIDER_FAILED",
      "gemini",
      null,
      "correlation",
      {
        reason: "OVERLAP",
        cueIndex: 0,
        cueCount: 1,
        offendingStart: 1,
        offendingEnd: 2,
        previousEnd: 1.5,
        audioDurationSeconds: 240,
        maxEnd: 241,
        endPastDurationCount: 1,
        endsNonDecreasing: true,
      },
    );
    for (const key of [
      "reason",
      "cueIndex",
      "cueCount",
      "offendingStart",
      "offendingEnd",
      "previousEnd",
      "audioDurationSeconds",
      "maxEnd",
      "endPastDurationCount",
      "endsNonDecreasing",
    ]) {
      expect(wrongCode).not.toHaveProperty(key);
    }
  });
});
