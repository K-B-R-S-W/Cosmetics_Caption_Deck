# Phase 4 Stage A — transcription hardening

## Step 0 audit (recorded before implementation, 2026-10-26)

- Browser `client.ts::extractPcmWav` decodes source media with Mediabunny, mixes channels, resamples to 16 kHz mono PCM16 and uploads WAV only. Source video is never uploaded. `audioLimits.ts`, browser post-extraction checks, reservation SQL/config, Storage bucket and claim SQL enforce 16,777,216 audio bytes. Bucket accepts audio/wav only. No 240-second or 150 MB source-video gate exists. Executor `validatePcmWav` checks actual download length, PCM format and derives duration from data size; caption ends allow 250 ms past audio duration. Source video size/type cannot be independently established by the server from extracted WAV, nor can an object be inspected before it exists at reserve. These are architectural limitations, not verified source properties.
- Authenticated finalize/retry use `lib/transcription/executor.ts`, not the spike route. The application orchestrates one provider attempt; 225-second provider and 235-second overall deadlines sit inside 300-second route/lease. Malformed JSON and MAX_TOKENS fail validation without an application retry. Audit correction from inspecting the installed SDK during implementation: `@google/genai` defaults to five HTTP attempts internally, so the old application did not have an explicit, unified retry policy. The development spike route has a weaker JSON-as-caption fallback and direct writes; production disables it.
- Existing states: reserved/uploading/queued -> processing -> completed/failed/timed_out; uploads can expire. Claim and complete/fail RPCs lock rows and enforce lease ownership. Recovery runs for expired processing leases and stale uploads. First failure releases daily reservations once, retains audio for a 7,200-second manual retry window; second attempt is final. Storage capacity releases only after confirmed object cleanup. There is no cancellation state, server cancel action, or global Gemini cap. One active job per user is enforced by SQL and a partial unique index.
- Gemini schema asks for an array of start/end MM:SS strings and text, without words. Conversion preserves strict segment validation; stored job result is `{version:1,captions:[{s,e,t}]}`. Client drops any extra fields. Document v17 already supports words with timingSource provider/approximate/manual, but transcription creates equal-width approximate words. Existing fields can represent model/estimated timing without a version bump.
- Daily limits are nullable and seeded NULL; reservation SQL checks each only when non-NULL. Existing rate limit is five reservation attempts per user per 60 seconds (idempotent replays excluded); no quota changes are planned. Repeated rapid cancellation can still hit this existing rate limit.

## Planned files and changes (before implementation)

- `lib/transcription/audioLimits.ts`: shared source/audio limits and declaration validation; tests alongside it.
- `lib/transcription/reservation.ts`, reservation route and tests: require source declarations, validate before reservation, persist declarations through a new RPC.
- `lib/transcription/executor.ts`, `executorTiming.ts`, `supabaseExecutor.ts`, new retry helper/tests: budgeted retries, fallback, cancellation monitoring, atomic capacity acquisition, waiting/retrying progress and actual WAV gates.
- New migration in `supabase/migrations/`: declaration wrapper, capacity config/atomic slots using existing job leases, cancel RPC, progress RPC, terminal/recovery release and security grants; historical migrations unchanged.
- New cancel route and tests; `jobStatus.ts`: expose safe progress.
- `lib/transcription/client.ts`, tests, `components/editor/EditorClient.tsx`: source preflight, server cancellation, waiting/retry messages and existing manual retry path.
- `lib/transcription/captionResult.ts`, new word timing helper/tests, `lib/captions/document.ts` and tests: validate/estimate words and preserve them on import using existing fields. `components/editor/WordTimingControls.tsx`: only the requested estimated note; no timing-engine changes.
- `app/api/transcribe/executor/route.ts`: disable obsolete unsafe spike execution in favor of the authenticated lifecycle.
- `tests/transcription-flow.spec.ts`: mocked lifecycle/limit coverage.
- This evidence and one pointer in `Test/evidence/phase3_status.md`; feature commit followed by documentation commit.

## Verification and owner acceptance

Plan addendum before gate edits: update `tests/transcription-executor-gate.spec.ts` for the new source-declaration contract using owner-provided fixture sidecars, and `tests/platform-spike.test.ts` to expect the retired spike's fail-closed response. Neither live suite will be run. The gate's HTTP-200/completed acceptance remains unchanged (superseded: see the follow-ups below; the current gate also accepts settled polled completion and waives the response-region check for it).

Feature commit: `b51a360` (`feat: harden transcription limits cancellation retries and capacity`). Local implementation and the checks below are complete. No live SQL, provider calls, migrations, deployment or Stage B work was performed. Database concurrency/counter behavior has static SQL contract coverage and mocked executor coverage, not executed PostgreSQL evidence. Hosted acceptance remains pending.

## Limits, constants and validation

- Shared browser/server source constants live in `lib/transcription/audioLimits.ts`: maximum source video 150,000,000 bytes (decimal MB); MP4 `video/mp4`, MOV `video/quicktime`, WebM `video/webm`; maximum duration 240 seconds plus 0.25 seconds of container/decoder tolerance. Non-finite, non-positive duration and non-integer/non-positive source bytes are rejected. Source type/size are checked before duration parsing or decoding, duration before extraction/upload; extraction independently rechecks parsed duration.
- Extracted audio remains PCM16, 16,000 Hz, mono WAV. Existing audio ceiling and bucket limit remain 16,777,216 bytes; reservation storage budget remains 800,000,000 of 1,000,000,000 allocated bytes. No quota logic or UI changed.
- Reserve validates declarations before minting any upload capability, then the new service-only SQL wrapper validates and persists them in the same transaction as the existing reservation. Declaration equality is checked for idempotent replays. A new all-or-none database constraint allows historical NULL declarations but validates every populated declaration.
- Finalize claim reads Storage's actual byte count and MIME, rejecting `AUDIO_TOO_LARGE`, `MEDIA_MISMATCH`, or `AUDIO_TYPE_INVALID`. Rejected uploads become failed with cleanup scheduled and daily reservations released. Download checks the actual Blob length again, validates WAV structure/PCM format, derives real duration from data chunk bytes/sample rate/block alignment, enforces 240.25 seconds, and compares against the persisted declaration with 0.25-second tolerance. Oversized/long actual data cannot pass by declaring smaller numbers.
- Public source errors are `VIDEO_TOO_LONG`, `VIDEO_TOO_LARGE`, `VIDEO_TYPE_INVALID`, and `MEDIA_MISMATCH`; existing `AUDIO_TOO_LARGE` and budget behavior are retained. Invalid WAV content uses `AUDIO_INVALID`. Messages use plain English and do not transform Sinhala text.
- **Architectural limitation:** no uploaded object exists at initial reserve. Only extracted WAV exists at finalize, so the server can independently prove audio bytes/format/duration, but cannot prove the original source video's size/type. Source size/type remain declarations with browser checks. Independent server proof of the original video would require changing the upload architecture; this requirement is not fully met by the WAV-only flow.

## State machine, cancellation and cleanup

- Before: reserved/uploading/queued -> processing -> completed/failed/timed_out; stale uploads -> expired; one manual retry from first failed/timed_out -> processing.
- After: those database states remain, plus terminal cancelled. A processing job has `execution_phase` waiting/running/retrying and `provider_attempt` 1-4. The status API maps waiting/retrying phases to visible statuses; these phases still occupy the existing processing row and one-active-user index.
- `cancel_transcription_job` locks profile then owned job, returns unchanged final state for completed/failed/timed_out/expired/cancelled, otherwise atomically cancels, clears lease/result/retry eligibility, releases daily reservation counters once using the existing release marker, schedules existing durable cleanup, and releases the global slot through a terminal-state trigger. Reserved/uploading/queued/processing are covered, including waiting/retrying phases. Cancelled jobs are outside the unchanged active-job index and free the user's active slot immediately.
- A server monitor polls cancellation once per second and aborts the provider's combined AbortSignal in the same invocation. Other invocations rely on conditional completion: the completion RPC locks the row and requires processing, the current lease owner and a live lease. A late result cannot overwrite cancelled. Failure also respects terminal state. Browser generations prevent a cancelled request settling over a newly started job.
- **Storage-release qualification:** usage counters and execution slots release immediately. Storage capacity releases through `mark_storage_cleanup_succeeded` only after confirmed object deletion, as before. For cancellation during reserved/uploading, cleanup is deferred to the existing 8,100-second upload deadline because signed upload tokens last 7,200 seconds and cannot be revoked. This avoids a late upload leaving an unaccounted object. Immediate storage-budget release would violate that invariant and is deliberately not implemented. Cancellation of a processing job schedules cleanup immediately.
- Cancellation failures return a fixed safe server error. The obsolete `/api/transcribe/executor` spike now returns 410 in every environment (superseded: see the follow-ups below) so it cannot bypass the hardened lifecycle, accounting, capacity or cancellation checks. Its offline tests and the corresponding historical opt-in assertions were updated accordingly.

## Retry and concurrency design

- Default model is unchanged: `gemini-3.1-pro-preview`. Optional `GEMINI_FALLBACK_MODEL` enables one attempt with the configured fallback after primary retry exhaustion; empty/unset disables it. The model actually used is stored in result metadata and copied into job.model at successful completion.
- Retry classification: 429/500/503, network errors and abort/timeout errors only (status list superseded: see the follow-ups below). 400/401/403 and other HTTP errors do not retry or fall back; safety/content blocks do neither. Malformed/truncated JSON gets at most one retry globally, then `RESULT_INVALID`. Other segment validation errors retain their existing safe diagnostics and fail without a provider retry.
- Three primary attempts maximum, each capped at 60,000 ms; optional fallback makes at most four total. SDK retries are explicitly disabled (`attempts: 1`) so the application owns this count. Exponential base is 1,000 ms with equal jitter in [50%,100%]: 500-1,000 ms after attempt one, 1,000-2,000 ms after attempt two, and 2,000-4,000 ms before an eligible fallback. Retry-After seconds or HTTP date is a minimum delay, including fallback. The SDK drops response headers from ApiError, so a custom fetch retains only the retry hint on errors, not URLs, keys, audio, bodies or other headers.
- Overall application deadline remains 235,000 ms inside the 300-second route and lease. A next attempt is permitted only if its full 60,000-ms ceiling plus 15,000-ms persistence margin and any backoff fit. Otherwise `PROVIDER_BUDGET_EXHAUSTED` is persisted. Waiting, download and retries share this budget. Existing manual retry eligibility and its 7,200-second audio retention window remain unchanged.
- Global concurrency is configured in the singleton `transcription_execution_config.concurrency_limit`, default 4 (allowed 1-64). A database row is preferable to per-instance environment variables because every executor must use the same current cap atomically.
- `acquire_transcription_slot` locks that singleton before counting/inserting slots, then verifies the processing job's owner lease. Job ID is unique in the slot table. Extra executors publish waiting and poll for capacity every 1,000 ms; they start automatically in the same invocation once a slot frees. Waiting is capped at 60,000 ms, then fails with `SLOT_WAIT_TIMEOUT` and the existing manual retry option. There is no FIFO fairness guarantee.
- Success/failure/cancel/recovery terminal transitions delete the slot through a trigger; executor finally also releases its own slot. Slots expire with the existing 300-second job lease; a taker removes expired slots even before Cron recovery. A killed invocation is bounded by lease expiry plus the existing recovery Cron cadence (configured every five minutes in migration 20261003000001), not by the in-process 60-second waiting timer. Actual Cron health is an owner check.
- New tables have RLS enabled, client/public grants revoked, and service-role-only RPC grants with empty search_path. Historical migrations were not edited. Security patterns were checked against the [Supabase RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security) and the installed client/SDK types. The changelog markdown fetch was unavailable through the web tool; no new Supabase SDK API was introduced.

## Segment and word timing

- Segment validation and timing remain authoritative and unchanged: non-negative, non-overlapping, minimum 0.3-second segments, maximum end audio duration +0.25 seconds. The response schema now optionally includes words `{text,start,end}` with absolute numeric seconds; segments retain MM:SS strings before normalization.
- Word tokens follow the existing document whitespace-token definition. Model words must be present, have exactly one matching text token each, finite positive-length intervals, non-negative/non-overlapping monotonic timing and lie entirely inside their segment. Word tolerance is zero; invalid entries cause estimation, not job failure.
- Missing/wrong-count/non-monotonic/out-of-bounds/zero/negative words are estimated by segment duration weighted by Unicode grapheme count using Intl.Segmenter (minimum weight one). Sinhala, English and mixed strings are covered. Segment start/end are never changed to accommodate words.
- Job results retain words and cue `timingSource: model|estimated`. Browser parsing revalidates words; document import maps model to existing `TimedWord.timingSource = provider` and estimated to existing `approximate`. The saved document remains version 17; no saved field or document migration is needed. The Word timing panel shows only the requested plain-text estimated-cue note. Timing-engine, renderer and exporter behavior were not changed.

## Quotas and rate limiting

- No new per-user quotas, quota UI or quota changes. Existing `daily_job_limit` and `daily_audio_byte_limit` allow NULL and were seeded NULL by 20261015064700; existing reserve SQL checks them only when non-NULL. The new wrapper delegates to that logic and does not set either field. Their hosted values were not queried.
- Existing rate limiting remains five new reservation attempts per user per rolling 60 seconds; same-key replays are excluded. This allows five starts per minute, comfortably above sequential four-minute transcription workflows. Rapid repeated cancel/new-start churn can still hit the existing rate limit, and the shared storage budget can still deny reservations; cancellation frees the active-job slot, not those safeguards. The one-active-job rule is unchanged.

## Local verification (no external service/provider/database execution)

- `npm run typecheck`: PASS, including the updated owner gate.
- `npm run lint`: PASS.
- `npx vitest run --maxWorkers=2 --reporter=dot`: PASS, 127 files passed / 6 skipped; 1,478 tests passed / 53 skipped. Worker cap: 2. Live flags were not enabled; skipped live suites remain skipped. Focused final transcription/API rerun: 19 files / 226 tests passed.
- `npx playwright test tests/transcription-flow.spec.ts tests/editor-shell.spec.ts tests/transitions.spec.ts tests/export-options.spec.ts tests/export-proof.spec.ts tests/template-readability.spec.ts --workers=2 --reporter=line`: PASS, all 68. This includes all four export-options tests. Final transcription-flow rerun after progress handling changes: all 4 passed. Auth is the existing local stub; transcription routes/uploads are mocked.
- `npx playwright test --config=playwright.production.config.ts tests/visual-shell.spec.ts tests/csp-violations.spec.ts --workers=2 --reporter=line`: PASS, production build and all 19 tests (18 visual shell + 1 enforced production CSP gate).
- No snapshots were updated. Export-options, template/readability and every other baseline PNG are unchanged. Therefore no new changed snapshot awaits approval; any earlier pending approvals remain pending. Any subsequent owner-requested transcription UI snapshot changes must be labelled **PENDING owner approval**.
- Coverage includes browser preflight; reserve declarations; actual long/large/mismatched WAV rejection; wrong upload metadata; cancel route states/idempotent final-state forwarding; in-flight abort and late-result discard; bounded waiting; four mocked running jobs/fifth waiting and automatic start; retry classification/jitter/Retry-After/budget/fallback/malformed JSON; timing validation/provenance and grapheme estimation. Static SQL contracts check RLS/grants, singleton locking before count, expiry reclamation, terminal slot release, once-only usage release and durable cleanup. Mock/static tests do not prove PostgreSQL lock races or hosted counter accounting; those checks are explicitly pending below.
- Export-proof writes a tracked scratch MP4 during testing; it was restored to its original HEAD bytes after verification and is not part of these changes.

## Migration and exact owner commands (NOT RUN)

Only new migration: `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql`. Review/apply it before deploying the matching application. It creates execution config/slots, adds declaration/progress fields and cancelled, and adds/replaces the scoped lifecycle functions and terminal-release trigger. It is written idempotently, but no PostgreSQL execution or double-application test was performed.

From the repository root, against the intended already-linked project:

```powershell
npx supabase migration list --linked
npx supabase db push --linked --dry-run --skip-vault
# Confirm that only the intended migration is pending before running:
npx supabase db push --linked --skip-vault
```

CLI flags were verified using local `db push --help`. Do not put passwords, connection strings or secret values into commands, reports or commits. `--skip-vault` prevents unrelated vault updates. If the project is not already linked, link it deliberately to the intended project first.

To change the cap later, an owner with database privileges can run:

```sql
update public.transcription_execution_config set concurrency_limit = 4 where singleton;
```

Do not change the nullable daily limits. Confirm they remain NULL and confirm the existing recovery/cleanup schedules are healthy before hosted acceptance.

## Owner live acceptance (NOT RUN)

1. Apply/review the new migration and deploy the matching code. Check function/table grants, RLS, initial cap=4, nullable daily limits, existing bucket limit/MIME, and Cron health. Reapply the migration to a disposable database to verify idempotence; exercise simultaneous SQL acquires there to verify no double-take.
2. Prepare each existing `tests/fixtures/fixture_4min_N.wav` plus `fixture_4min_N.wav.source.json` for N=1..5. Sidecars contain actual original source-video metadata: `{"sourceBytes":12345678,"sourceType":"video/mp4","durationSeconds":240}` (numbers are an example only; use the real source size/duration). The gate now fails closed if a sidecar is missing/invalid and does not invent source facts. Ensure WAV duration matches the source within 0.25 s. Keep fixture audio and source metadata local.
3. With the gate's existing environment prerequisites and five fixture pairs prepared, explicitly opt in and run `npm run test:executor:gate` with `RUN_LIVE_DB_TESTS=1` and `RUN_EXECUTOR_GATE=1` set in the owner shell. Do not paste secret values into evidence. The gate still requires HTTP 200/completed responses, correct region/timings, settled cleanup and restored capacity; polled completion is diagnostic only (superseded: see the follow-ups below; the current gate accepts settled polled completion and waives the response-region check for it). Unset live opt-ins afterward.
4. Start four jobs simultaneously from four team accounts and observe four slots; start a fifth from another account and observe waiting, then automatic execution when a slot frees. Repeat simultaneous last-slot acquisition, provider failure, cancellation and killed-invocation/lease-expiry scenarios. Verify slots/counters and pending cleanup after each. Test the 60-second wait timeout. The existing per-user active-job rule prevents doing this with one account.
5. Cancel a reserved/uploading job and a mid-Gemini job; repeat cancellation, race completion, and cancel already finished jobs. Verify cancelled rows never receive results, counters release once, a new job is immediately allowed under the unchanged rate/storage safeguards, slots release, and cleanup settles after its appropriate deadline. For a cross-invocation cancellation, a remote provider request may continue until its deadline; its result must be discarded.
6. Use a real video longer than 240.25 seconds, one larger than 150,000,000 bytes, and an unsupported type; confirm browser messages. Bypass the browser with small declarations and long/large/wrong uploaded audio; confirm distinct server error codes, terminal failure, cleanup and no provider invocation. Original video size/type cannot be proven from a WAV-only upload; that remains the architecture limitation above.
7. Check real Sinhala/English/mixed results, preserved segment times, valid provider word times, estimated missing-word note and saved/reloaded provenance. Exercise provider throttling/recovery and configured/unset fallback in a controlled owner environment; confirm actual model metadata.

Stop boundary: Stage B has not started. Hosted readiness is not established by this local evidence.

## Complete changed-file inventory

Feature commit (32 files):

- `app/api/transcribe/executor/route.test.ts`
- `app/api/transcribe/executor/route.ts`
- `app/api/transcription/jobs/[jobId]/cancel/route.test.ts`
- `app/api/transcription/jobs/[jobId]/cancel/route.ts`
- `app/api/transcription/reservations/route.ts`
- `components/editor/EditorClient.tsx`
- `components/editor/WordTimingControls.tsx`
- `lib/captions/document.ts`
- `lib/transcription/audioLimits.test.ts`
- `lib/transcription/audioLimits.ts`
- `lib/transcription/captionResult.test.ts`
- `lib/transcription/captionResult.ts`
- `lib/transcription/client.test.ts`
- `lib/transcription/client.ts`
- `lib/transcription/executor.test.ts`
- `lib/transcription/executor.ts`
- `lib/transcription/executorTiming.ts`
- `lib/transcription/hardeningMigration.test.ts`
- `lib/transcription/jobStatus.ts`
- `lib/transcription/providerRetry.test.ts`
- `lib/transcription/providerRetry.ts`
- `lib/transcription/reservation.test.ts`
- `lib/transcription/reservation.ts`
- `lib/transcription/safeTranscriptionError.ts`
- `lib/transcription/supabaseExecutor.test.ts`
- `lib/transcription/supabaseExecutor.ts`
- `lib/transcription/wordTiming.test.ts`
- `lib/transcription/wordTiming.ts`
- `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql`
- `tests/platform-spike.test.ts`
- `tests/transcription-executor-gate.spec.ts`
- `tests/transcription-flow.spec.ts`

Documentation commit: `Test/evidence/phase4_stageA.md` and the one-line pointer in `Test/evidence/phase3_status.md`.

## Follow-up: restore the gate environment discriminator (2026-10-26)

Stage A's unconditional 410 response removed the gate's Production/Preview discriminator and caused the Preview probe to fail with unexpected HTTP 410. The closed spike now returns 403 when VERCEL_ENV is production and 410 otherwise, retaining the same SPIKE_EXECUTOR_DISABLED JSON body and Cache-Control: no-store. It still performs no database or Gemini work. The Preview probe accepts 410, retains legacy 401/500 acceptance for older deployments, and preserves Production refusal, HTML protection, 404 and other-status diagnostics. Route/probe unit tests and the historical platform-spike Production assertion were updated.

Offline verification: `npm run typecheck` and `npm run lint` passed. The affected Vitest files passed (14 tests passed, 20 skipped; the platform-spike live suite remained skipped). `npx vitest run --maxWorkers=2 --reporter=dot` passed: 127 files passed / 6 skipped; 1,480 tests passed / 53 skipped. The live executor gate was not run locally. No live tests, SQL, Gemini calls, deployment or secret output occurred. Existing untracked fixture files were left untouched.

## Follow-up: retry gateway timeouts and report safe provider diagnostics (2026-10-26)

A reported live failure had PROVIDER_FAILED with upstreamStatus 504; the retry classifier omitted gateway failures. Retryable HTTP statuses are now 429/500/502/503/504. Other HTTP statuses and safety/content blocks remain non-retryable. The three-primary-attempt policy, optional single fallback, jitter, Retry-After, 60,000-ms attempt cap, 235,000-ms overall budget and 15,000-ms persistence margin are unchanged. Mocked slow-504 tests cover only two calls after 65 seconds already elapsed, and only one after 110 seconds; both stop with PROVIDER_BUDGET_EXHAUSTED before another full attempt plus margin would exceed the budget. Fast exhausted 504s still produce PROVIDER_FAILED, with three attempts or four when fallback was actually attempted.

Failures now log and return only allowlisted providerStatus (integer HTTP status when available), providerAttempts (1-4), and fallbackTried (boolean). The gate's JSON report copies these validated fields from the failure response, without retaining URLs, keys, audio or provider response bodies. Attempt diagnostics count calls actually started, not a planned retry. Budget exhaustion preserves the last HTTP status in providerStatus.

Persistence qualification: inspection found that transcription_jobs_result_state_check requires result_document and result_metadata to be NULL unless status is completed (migration 20261015074848). Persisting provider diagnostics in that JSON column on a failed job would violate the existing schema. Under the request's log-only allowance and prohibition on SQL changes, no diagnostic database write or new job-status field was added. Diagnostics are available in server logs and the safe failure response/gate report; when the response is dropped, the gate cannot recover these fields from job polling. Existing failure-code persistence is unchanged. No migration, SQL execution, live test, real Gemini call, gate run or deployment was performed.

Offline verification: `npm run typecheck` and `npm run lint` passed; affected Vitest files passed (4 files, 73 tests). `npx vitest run --maxWorkers=2 --reporter=dot` passed: 128 files passed / 6 skipped; 1,499 tests passed / 53 skipped. The live gate was not run locally.

## Follow-up: output-token cap and owner-accepted operational checkpoint (2026-10-27)

This section records existing local gate reports and owner-reported observations. No new live test, SQL/migration, Gemini call or deployment was performed for this documentation closeout. Earlier NOT RUN/PENDING statements are historical implementation-time records; the status table below records that checkpoint and is superseded by the Phase 4 closeout below.

### Commit identity and token-cap fix

Verified from local Git history before editing:

- `f25bc425c1f33e11f53dc95e9843ea8dc382f802` — `Raise transcription max output tokens to 32768 to fix OUTPUT_TRUNCATED`. This was HEAD before this documentation-only closeout and is the deployed commit identified by all three reports below.
- `5952d35150914e44706a454ded840d10f15ff9ea` — `fix: retry provider gateway failures and report safe diagnostics`.
- `427f98d6511ed6213a2d8eec4203a2351f17d03a` — `docs: record gateway retry fix and diagnostic schema limitation`.
- `f2f43bfbae23579fdabe8e914eee00611c406bbc` — `Test Fixture Update`.

Before the token-cap fix, fixture 5 failed twice with RESULT_INVALID in earlier gate runs (owner-reported). The owner reports that the Vercel runtime entry `[transcription-executor] request failed` showed stage=parse and reason=OUTPUT_TRUNCATED. The identified cause was the 8,192 output-token cap: thinking tokens count against the cap, and the requested per-word text/start/end objects with Sinhala text are token-heavy. The maximum supported audio is 240 seconds plus the existing 0.25-second tolerance, making these four-minute fixtures the supported worst case. Truncation was retried once with the same prompt/cap and failed again. These earlier failures are owner-reported, not independently established by the three post-fix reports.

Commit `f25bc42` raised TRANSCRIPTION_MAX_OUTPUT_TOKENS from 8_192 to 32_768 in `lib/transcription/supabaseExecutor.ts` and updated the matching assertion in `lib/transcription/supabaseExecutor.test.ts`. The [official Gemini model documentation](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-pro-preview) lists a 65,536-token output limit for gemini-3.1-pro-preview. Retry limits remain three primary attempts, a 60-second attempt cap and a 235-second overall budget; the prompt, response schema and ThinkingLevel.LOW are unchanged. This was an executor-only change: `tests/timestamp-experiment.live.test.ts` retains its own independent FULL_FILE_MAX_OUTPUT_TOKENS = 8_192 and does not depend on the executor constant.

### Sanitized post-fix gate results

The following numbers were decoded from the existing UTF-16 local reports. All three identify deployed commit `f25bc425c1f33e11f53dc95e9843ea8dc382f802`. Only sanitized outcome/count/timing data are recorded here; no raw logs, URLs, correlation IDs, secrets or provider bodies are copied.

| Report | Result | Completed by response | Completed via poll | client_dropped | PROVIDER_FAILED jobs | p50 / p95 / max total (ms) |
|---|---|---:|---:|---:|---:|---|
| `fix3-1.log` | PASS | 5/5 | 0 | 0 | 0 | 8,866 / 14,455 / 14,455 |
| `fix-1.log` | FAIL | 3/5 | 1 | 2 | 1 | 10,985 / 21,500 / 21,500 |
| `fix3-2.log` | FAIL | 1/5 | 3 | 4 | 1 | 10,853 / 10,853 / 10,853 |

Every report ends with cleanupPendingJobs=0, remainingOwnedObjects=0, startingCapacity=0 and endingCapacity=0. No OUTPUT_TRUNCATED or RESULT_INVALID appears in these post-fix reports. The failed batches each contain one PROVIDER_FAILED job plus finalize connection resets. In fix3-2, four of five finalize requests reset and three jobs completed via polling.

Latency summaries use only runs with returned response timings. In particular, fix3-2's p95 is based on its one returned response, not all five jobs. The clean fix3-1 pass has timings for all five completed responses, with p95 14.455 seconds against the unchanged 240-second requirement.

### Provider failures, connection resets and owner decision

The owner reports from Vercel runtime entries `[transcription-executor] request failed` that both PROVIDER_FAILED jobs encountered Gemini upstream HTTP 504 on all three attempts, with fallbackTried=false. The gate report fields providerStatus/providerAttempts/fallbackTried/upstreamStatus are null for these jobs because their finalize responses were dropped; job polling preserved the final PROVIDER_FAILED code but could not recover provider diagnostics, as explained in the preceding follow-up. The 504/attempt/fallback details are therefore owner-reported, not independently verified from these local reports.

Owner-reported configuration and policy: no fallback is configured and none will be configured; GEMINI_FALLBACK_MODEL stays unset because Flash models are not permitted. The configured-model allowlist in `lib/transcription/geminiModel.ts` contains gemini-3.1-pro-preview plus gemini-3.5-flash, gemini-3.5-flash-lite and gemini-3.8-flash. This closeout does not change that code or inspect secret values.

Finalize ECONNRESET occurred in streaks: zero of five requests in fix3-1 versus four of five in fix3-2. Across the three reports, six finalize requests dropped; four of those jobs completed server-side and were accepted through settled polling, while two ended PROVIDER_FAILED. The cause is not established. The owner's local network path is the leading hypothesis, not a verified diagnosis; a hotspot/other-network comparison was NOT RUN. The current gate accepts settled polled completion and waives the response-region check for those runs; the earlier diagnostic-only wording above is superseded.

Owner-reported decision, not independently verified here: the owner accepted the gate as an operational checkpoint and accepted the rare upstream 504 failure for now, then chose to move on. The owner also reports that a real three-minute file transcribed successfully. This is not a claim that every acceptance scenario or the accuracy release gate passed.

Sample limitation: the three post-cap-change reports contain two PROVIDER_FAILED jobs in 15 fixture executions. The owner reports zero such failures in about 20 executions before the cap change. These small samples do not establish a reliable failure rate or a causal relationship with the token-cap change; "rare" describes the owner's accepted risk, not a statistically established rate.

### Updated Owner live acceptance status

| Step | Status | Evidence and remaining qualification |
|---|---|---|
| 1. Migration, deployment, security and operational checks | PARTIAL | All three reports identify deployed executable commit f25bc42, matching HEAD before this documentation-only closeout. Migration parity, grants/RLS, nullable quota values, Cron health, migration idempotence and simultaneous SQL acquisition are not evidenced. |
| 2. Five WAV fixtures and source-declaration sidecars | DONE | All five local WAVs and tracked sidecars are present; read-only audit found 240.0-second audio and declarations valid under current limits and matching audio duration. Fixture update commit: f2f43bf. Original-video properties remain declaration-based, as documented above. |
| 3. Five-fixture executor gate | DONE | fix3-1 records a clean 5/5 response PASS, p95 14,455 ms, no drops and settled cleanup/capacity. fix-1 and fix3-2 failed with the outcomes above; the owner accepted the operational checkpoint with those qualifications. This does not close the accuracy release gate. |
| 4. Live concurrency, waiting and lease-expiry scenarios | NOT RUN | No owner-run evidence for four simultaneous accounts/fifth waiting, last-slot races, failure/cancel/lease-expiry slot release or the waiting timeout. Existing mock/static coverage is not live acceptance evidence. |
| 5. Live cancellation, races and restart scenarios | NOT RUN | No owner-run evidence for upload/mid-Gemini cancellation, idempotency, late-result discard, immediate restart, counter release or eventual cleanup. |
| 6. Live adversarial limit checks | NOT RUN | No owner-run evidence for too-long, oversized, wrong-type or misleading-declaration rejection. A successful three-minute file does not exercise these rejection paths. |
| 7. Real transcription, timing and provenance checks | PARTIAL | Real jobs completed and the owner reports a successful three-minute file. Saved/reloaded provenance and ground-truth text/timing accuracy are not evidenced. The two 504 failures and no-fallback policy are owner-reported; configured-fallback testing is not applicable under that policy. |

The broader Phase 4 accuracy release gate remains **OPEN**: CER/WER, exact glossary matches, human-reference boundary scoring within +/-150 ms (including the no-more-than-150-ms-early-end rule), and five scored runs against a human-approved transcript have not been evidenced. Section 9 thresholds and latency requirements are unchanged. **Stage B is not defined in the repository**; this operational checkpoint does not invent a scope or authorize starting it.

## Phase 4 closeout (2026-10-27)

### Owner decision and accuracy exception

Owner-reported decision, not independently verified here: Phase 4 is closed as an owner-accepted state with the exceptions below. The owner judged real-world transcription accuracy as about 90% correct during manual review and acceptable. This is **NOT a measured CER/WER score**. The section 9 accuracy release gate was **NOT RUN**: five scored runs against a human-approved mixed Sinhala/English transcript, median CER <= 15%, worst run <= 25%, 100% glossary exact match, and >= 95% of boundaries within +/-150 ms. This is an owner-accepted exception, not an accuracy-gate pass. The plan's thresholds and latency requirements are unchanged.

Transcription must remain presented as a draft requiring manual review. Read-only inspection found that `components/editor/EditorClient.tsx:1267` says "Transcription complete. Captions are ready to review." It invites review but does not explicitly label the result as a draft or say manual review is required. That wording gap is recorded here; no application code was changed.

### Not built, deferred (not shipped)

- Per-caption alternative-readings redesign and its measurement against ground truth are not built and deferred. Read-only searches of `components/` and `app/` found no reachable production alternative-readings feature, so nothing in production needs removal. `tests/timestamp-experiment.live.test.ts` is an opt-in experiment, not production UI.
- Provider-backed transcription confidence display is not built and deferred.

### Stage A owner live acceptance at closeout

All statuses and live observations in this table are **owner-reported, not independently verified here**. This table supersedes the earlier checkpoint status table; it does not convert mocked coverage into live acceptance.

| Step | Status | Owner-reported checks and remaining qualification |
|---|---|---|
| 1. Migration, deployment, security and Cron checks | PARTIAL | Unchanged from the checkpoint: migration parity/idempotence, grants/RLS, nullable quota values, Cron health and simultaneous SQL acquisition are not evidenced. |
| 2. Fixtures | DONE | The five fixtures and declaration sidecars were accepted at the existing operational checkpoint; see the preceding follow-up. |
| 3. Executor gate | DONE (operational checkpoint) | The owner accepted the existing gate results and exceptions documented above, including the clean 5/5 pass. This is not an accuracy-gate pass. |
| 4. Live concurrency, waiting and lease expiry | NOT RUN | Four simultaneous accounts, fifth-account waiting, last-slot race, 60-second wait timeout and killed-invocation/lease-expiry recovery were not run. The owner deferred these until all phases are complete because project creation is built last. They **must run before any production release**. Slot/concurrency behavior currently has mocked-executor and static SQL-contract coverage only. |
| 5. Cancellation | PASS for checks run | The UI showed cancelled with captions unchanged; the job row showed status cancelled; a new transcription could start immediately; execution-slot count was 0 afterwards. Cross-invocation/race, repeated-cancel and cancel-after-finished variants were **not separately verified/reported**. |
| 6. Browser limits | PASS for browser checks; server bypass NOT RUN | A video longer than 4 minutes, a video over 150 MB and an unsupported file type were each rejected with their own message and nothing was transcribed. A 159,781,701-byte MP4 was rejected on Transcribe with "Choose a video no larger than 150 MB." A 200 MB file was also rejected. Adding a video to the editor is not size-checked; the limit applies when transcription starts. Bypassing the browser with small declarations and long/large/wrong audio to exercise server-side checks was **NOT RUN**. |
| 7. Real results, provenance and fallback | PARTIAL | The owner manually reviewed real Sinhala/English results. Saved/reloaded provenance and ground-truth timing accuracy are not evidenced. Fallback is not configured; Flash models are not permitted. |

### Related editor commits since the checkpoint

- `1afd59e9fbddca26dd6cdf8fcbc69ecfce1bc998` — clear stale word-strip zoom notice; see [word-timing polish evidence](word_timing_polish_4b3c.md).
- `feb75703c436392d78218c4f6dee84d758efdf6c` — raise timeline max zoom to 2400%: 22.92x is needed for 40 ms words; measured 8x versus 24x showed no regression under the documented comparison rule. See [word-timing polish evidence](word_timing_polish_4b3c.md) for measurements and qualifications.

This documentation closeout ran no tests, live executor gate, SQL/migrations, Gemini calls or deployment. No snapshots or application files changed.

**Phase 4 CLOSED by owner decision (owner-reported)** with these open items: accuracy gate not scored; alternatives and confidence not built; Step 1 partial; Step 4 not run (owner-deferred, must run before production release); server-side bypass checks not run; Step 7 provenance/timing accuracy not evidenced.
