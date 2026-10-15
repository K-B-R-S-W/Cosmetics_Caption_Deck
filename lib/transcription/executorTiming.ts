/**
 * Executor timing budget. The 225 s provider ceiling leaves 10 s for
 * authentication, claim, download, validation and persistence inside the
 * 235 s application deadline; the 300 s platform/lease ceiling leaves a
 * further 65 s for failure persistence and lease recovery safety.
 */
export const EXECUTOR_TIMING = Object.freeze({
  leaseSeconds: 300,
  overallDeadlineMs: 235_000,
  geminiDeadlineMs: 225_000,
  maxDurationSeconds: 300,
});

export const EXECUTOR_MAX_DURATION_SECONDS = EXECUTOR_TIMING.maxDurationSeconds;
