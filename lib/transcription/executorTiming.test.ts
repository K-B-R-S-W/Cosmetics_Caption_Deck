import { describe, expect, it } from "vitest";

import { EXECUTOR_TIMING, EXECUTOR_MAX_DURATION_SECONDS } from "./executorTiming";
import {
  GEMINI_HYDROGEN_ATTEMPT_MS,
  GEMINI_PRO_ATTEMPT_MS,
} from "./geminiModel";
import { PROVIDER_RETRY } from "./providerRetry";

describe("executor timing", () => {
  it("keeps the Hobby 300 s platform ceiling", () => {
    expect(EXECUTOR_TIMING.maxDurationSeconds).toBe(300);
    expect(EXECUTOR_MAX_DURATION_SECONDS).toBe(300);
    expect(EXECUTOR_TIMING.leaseSeconds).toBe(300);
  });

  it("reserves a persistence tail inside 300 s", () => {
    expect(EXECUTOR_TIMING.overallDeadlineMs).toBe(285_000);
    expect(EXECUTOR_TIMING.geminiDeadlineMs).toBe(285_000);
    expect(EXECUTOR_TIMING.maxDurationSeconds * 1_000 - EXECUTOR_TIMING.overallDeadlineMs)
      .toBeGreaterThanOrEqual(PROVIDER_RETRY.marginMs);
  });

  it("fits setup + Hydrogen + Pro fallback + margin in the deadline", () => {
    expect(
      EXECUTOR_TIMING.modelSetupAllowanceMs +
      GEMINI_HYDROGEN_ATTEMPT_MS +
      GEMINI_PRO_ATTEMPT_MS +
      PROVIDER_RETRY.marginMs,
    ).toBeLessThanOrEqual(EXECUTOR_TIMING.overallDeadlineMs);
  });
});
