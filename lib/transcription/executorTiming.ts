/**
 * 285 s application deadline inside the 300 s platform/lease ceiling.
 * Provider attempts use per-model ceilings from geminiModel.ts (160 s Hydrogen,
 * 100 s Pro fallback), and another attempt requires its full ceiling plus 15 s.
 * The 15 s tail after the latest allowed provider start is for persistence and
 * cleanup. Tune these after a real 4-minute Preview run.
 */
export const EXECUTOR_TIMING = Object.freeze({
  leaseSeconds: 300,
  overallDeadlineMs: 285_000,
  geminiDeadlineMs: 285_000,
  maxDurationSeconds: 300,
  modelSetupAllowanceMs: 10_000,
});

export const EXECUTOR_MAX_DURATION_SECONDS = EXECUTOR_TIMING.maxDurationSeconds;
