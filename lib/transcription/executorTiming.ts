/**
 * 235 s application deadline inside the 300 s platform/lease ceiling.
 * Provider attempts are capped at 60 s by providerRetry; another attempt
 * requires its full ceiling plus 15 s for persistence and cleanup.
 * geminiDeadlineMs remains the legacy upper bound for diagnostic callers.
 */
export const EXECUTOR_TIMING = Object.freeze({
  leaseSeconds: 300,
  overallDeadlineMs: 235_000,
  geminiDeadlineMs: 225_000,
  maxDurationSeconds: 300,
});

export const EXECUTOR_MAX_DURATION_SECONDS = EXECUTOR_TIMING.maxDurationSeconds;
