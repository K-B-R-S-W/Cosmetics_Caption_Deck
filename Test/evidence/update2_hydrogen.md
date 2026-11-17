# Hydrogen primary / 3.1 Pro fallback

Date: 2026-11-17

## Model profiles

| Model | Thinking | Max output | Attempt ceiling |
| --- | --- | --- | --- |
| `gemini-4-hydrogen` (primary) | `MEDIUM` | 65,536 | 160 s |
| `gemini-3.1-pro-preview` (fallback) | `LOW` | 32,768 | 100 s |

- Primary attempts: 2. Fallback attempts: 1. Provider margin: 15 s.
- `EXECUTOR_TIMING.overallDeadlineMs = 285_000`; lease and `maxDuration` remain 300 s.
- These ceilings are starting values from Colab evidence and can be tuned after a
  real 4-minute Preview run. They live in named config
  (`GEMINI_HYDROGEN_ATTEMPT_MS`, `GEMINI_PRO_ATTEMPT_MS`,
  `EXECUTOR_TIMING`).
- `GEMINI_FALLBACK_MODEL` defaults to 3.1 Pro, accepts an allow-listed value,
  and `off` disables it. A fallback equal to the primary is ignored.
- Unknown `GEMINI_MODEL` / claimed model values normalize to Hydrogen, including
  jobs reserved with the removed flash models.

## Timing

Expected 4-minute dense speech (Hydrogen medium ~130 s per Colab):

- Hydrogen succeeds: ~145 s including setup and persistence.
- Fast 429/503 then retry: ~147 s.
- Hydrogen timeout (160 s) then Pro (100 s): ~275 s; fits the 285 s provider
  deadline and the 300 s platform ceiling.
- Two full Hydrogen attempts, or Hydrogen >160 s plus Pro >100 s, cannot fit;
  the executor stops on budget and offers the existing job retry. No partial
  result is stored.

`MAX_TOKENS` still maps to `RetryableJsonError("OUTPUT_TRUNCATED")`. The first
truncation can retry the same profile if its full ceiling fits, otherwise the
single fallback may run if it fits; a second JSON failure fails the job without
persisting partial output.

## Where to read a finished job

- `transcription_jobs.result_metadata.model` — the model actually used
  (including a fallback).
- `transcription_jobs.result_metadata.timings.geminiMs` — provider time.
- `transcription_jobs.result_metadata.providerAttempts` and
  `.fallbackUsed` — attempts across primary/fallback and whether a fallback ran.
- `transcription_jobs.result_metadata.attempt` — the job-level retry attempt.
- The completion trigger copies the actual fallback model into
  `transcription_jobs.model`.
- Token usage (`thoughtsTokenCount`) is available from the SDK but is not
  persisted; no schema change was made.

## Timer audit

- Browser `POLL_TIMEOUT_MS` was 240 s; now `maxDurationSeconds * 1,000 + 30,000`
  = 330 s, longer than the 285 s server deadline and 300 s ceiling.
- Server lease: 300 s; stale-lease sweeper runs every 5 minutes and only picks
  `processing` rows whose lease already expired. The executor finishes/fails by
  285 s per attempt budget.
- Playwright `tests/transcription-executor-gate.spec.ts` still uses a 240 s job
  poll timeout and a 240 s p95 gate; `tests/platform-spike.test.ts` also gates at
  240 s. These are outside this task's allowlist and were not changed.
- `poll_timeout` still shows the generic transcription failure message and no
  retry button; with the raised browser timeout it should only happen if the
  browser stops polling independently.
