# Update 2, Run A evidence — forced-alignment worker + integration plan

Date: 2026-11-16
Scope: `workers/aligner/**`, `docs/fly-aligner-worker.md`, this file, `scratch/**` (ignored).
No app, transcription, editor, migration, Supabase, Vercel, package.json or TypeScript changes were made.

## A0 — read-only audit

### 1. Where a transcription job finishes, and on which runtime

- The job is executed synchronously by `executeTranscriptionJob` in
  `lib/transcription/executor.ts:328`; the result is persisted by the
  `complete` dependency (`lib/transcription/executor.ts:548-580`), wired to the
  `complete_transcription_job` / `complete_own_transcription_job` RPC in
  `lib/transcription/supabaseExecutor.ts:171-179`. The latest SQL definition is
  in `supabase/migrations/20261030054228_phase6_run3_provider_keys.sql:252-297`.
- The HTTP entry point is `POST /api/transcription/jobs/[jobId]/finalize`
  (`app/api/transcription/jobs/[jobId]/finalize/route.ts:27-62`). It runs on the
  Node.js runtime (`runtime = "nodejs"`, line 60) with `maxDuration = 300`
  (line 61, from `lib/transcription/executorTiming.ts:7-12`). This is a normal
  Vercel Node function, not an Edge function.
- The browser starts it in `finalizeAndPoll` (`lib/transcription/client.ts:612-640`,
  called at line 808) and polls job status in parallel.
- There is no `after()` alignment hook today. `after()` is used only for
  best-effort Sentry reporting (`lib/monitoring/server.ts:2,37`).
- Consequence for Run B: enqueue alignment only after the completion RPC has
  committed the result, and never inside the 300 s transcription response path.

### 2. Where the 16 kHz mono WAV lives, retention and deletion

- Bucket: `transcription-audio`
  (`lib/transcription/reservation.ts:6`).
- Object path: `<owner_id>/<project_id>/<job_id>/audio`
  (`supabase/migrations/20261030054228_phase6_run3_provider_keys.sql:188`).
- Upload deadline: `active_upload_slot_seconds = 8100` (2 h 15 min)
  (`supabase/migrations/20261015064700_phase2_step6_atomic_reservation.sql:22-60`;
  assigned at `supabase/migrations/20261030054228_phase6_run3_provider_keys.sql:196`).
- Row/media expiry: `orphan_retention_seconds = 82800` (23 h)
  (same config; assigned at line 197-198 of the provider-keys migration).
- Normal deletion is **immediate on transcription completion or failure**:
  the completion RPC returns `cleanup_audio_path` and `cleanup_token`
  (`supabase/migrations/20261030054228_phase6_run3_provider_keys.sql:288-295`);
  `cleanupNow` deletes the object and marks cleanup succeeded/failed in
  `lib/transcription/executor.ts:237-263,575-580`. The failure path does the
  same through `persistFailure` (`lib/transcription/executor.ts:300-308`).
- The cleanup Edge function (`supabase/functions/cleanup-expired-media/index.ts`)
  calls `cleanup_expired_jobs` and `claim_pending_storage_cleanup`, then deletes
  from the same bucket (`index.ts:103-165`). It is scheduled hourly by
  `select cron.schedule('hourly-audio-cleanup', '0 * * * *', ...)` in
  `supabase/migrations/20261003000001_cron_and_recovery.sql:237-238`.
  `cleanup_expired_jobs` expires reserved/uploading/queued jobs whose
  `expires_at` passed or which are older than one hour
  (`supabase/migrations/20261003000002_harden_security_and_cleanup.sql:94-141`).
- Consequence for Run B: alignment must either finish before `cleanupNow` or
  the completion path must defer `cleanup_pending` until the alignment reaches a
  terminal state. See the plan section 3.

### 3. `result_document` shape, `timingSource`, editor load and word-time consumers

- Stored shape: `ValidatedCaptionResult` in
  `lib/transcription/captionResult.ts:9-12`, i.e.
  `{ "version": 1, "captions": [ { "s", "e", "t", "words": [{ "text", "start", "end" }], "timingSource": "model" | "estimated" } ] }`.
  Built by `validateCaptionResult` (`captionResult.ts:205-305`); the word array
  is produced by `resolveTranscribedWords` (`lib/transcription/wordTiming.ts:6-27`).
- `timingSource` in the transcription result is `"model"` or `"estimated"`
  (`lib/transcription/wordTiming.ts:1-2`). In the editor document, per-word
  `TimedWord.timingSource` is `"approximate" | "provider" | "manual"`
  (`lib/captions/document.ts:30-36`). `fromTranscriptionResult`
  (`document.ts:655-675`) maps `model → provider`, otherwise `approximate`.
- Editor load/merge: the client parses `result_document` with `parseCaptions`
  (`lib/transcription/client.ts:268-...`, used at `:573` and `:667`), then
  `EditorClient` calls `fromTranscriptionResult` and dispatches the caption
  document (`components/editor/EditorClient.tsx:831`, also `:129`, `:1558`).
- Word times are consumed by:
  - `toRenderCaptions` / `mapWordTimes` (`lib/captions/document.ts:677-711`,
    `lib/captions/wordTimeMapping.ts:22-35`) for every render.
  - The canvas renderer's active-word and karaoke/sweep fill
    (`lib/renderer/canvasRenderer.ts:476-489`).
  - Regrouping, which only merges adjacent cues when both boundary words are
    `provider`-timed (`lib/captions/regroup.ts:120-130`).
  - Manual word-time editing, which marks words `manual`
    (`lib/captions/wordEditing.ts:117-121`).
  - Export renders the same `RenderCaption.words`; SRT export uses cue
    `startMs/endMs` (`lib/captions/srt.ts:321-327`).
- Important Run B gap: `result_document` word objects have **no stable `id`**.
  The editor creates ids client-side in `fromTranscriptionResult`
  (`document.ts:670-673`). An alignment job cannot return the app's word ids
  until Run B persists stable ids (recommended `c<caption>w<word>`) in the
  stored result or merges by `(captionIndex, wordIndex)`.

### 4. Fencing points for an alignment job

Existing project/job fencing:

- Project deletion starts with `delete_owned_project`
  (`supabase/migrations/20261029035714_phase5_stage_f_project_deletion.sql:231-311`):
  it locks the owner/profile, refuses a project whose `deletion_requested_at`
  is set, blanks the caption document, and records a `purge_after` barrier.
- A `BEFORE INSERT/UPDATE/DELETE` trigger on `transcription_jobs`
  (`guard_job_deletion`, registration at lines 1608-1609, body at 1574-1580)
  raises `PROJECT_NOT_FOUND` for any new active job or non-null result/lease on
  a deleting project. RLS also hides jobs of deleting projects
  (`:1613-1616`).
- `purge_deleted_projects` (`:332-393`) refuses to purge while any job is
  active, has an audio path, cleanup claim/token, lease, retry window, etc.
- Cancellation: `cancel_transcription_job`
  (`supabase/migrations/20261029035714_phase5_stage_f_project_deletion.sql:1190-1216`)
  sets `status = 'cancelled'`, clears result/lease/retry, and schedules audio
  cleanup. The route is `app/api/transcription/jobs/[jobId]/cancel/route.ts`.
- The executor polls `isCancelled` every second and before complete
  (`lib/transcription/executor.ts:341-348,550`).
- Cleanup Edge function and cron: see A0.2.
- Sentry: `reportServer` / `reportTerminalJob` (`lib/monitoring/server.ts:8-42`,
  registered via `instrumentation.ts:2-8`) are the existing error path.
- Rate limits: `rate_limit_count = 5` per `rate_limit_window_seconds = 60` per
  user (`supabase/migrations/20261015064700_phase2_step6_atomic_reservation.sql:43-59`);
  global transcription execution concurrency is 4
  (`supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:23-27`);
  daily job/byte limits are currently `null`. These are transcription limits,
  not aligner limits; the aligner needs its own start throttle.
- Flag convention: `process.env.NAME === "true"` in server-only config modules
  (e.g. `ownKeyEnabled()` in `lib/providerKeys/config.ts:2`), with names listed
  in `.env.example`.

Every place an alignment job must be fenced in Run B:

1. Enqueue: transcription job is `completed`; project exists and
   `deletion_requested_at is null`; no active alignment job for that job;
   `ALIGNER_ENABLED` is on.
2. Claim: project still not deleting; transcription job still completed and not
   cancelled; alignment row queued or its lease expired.
3. Complete: `jobId` + attempt token hash match; row is `claimed`; lease is
   valid; project not deleting; result still the same snapshot.
4. Fail: same fencing; a 409/410 means the job is gone.
5. Cancel: cancelling the transcription job must cancel/lease-fence the
   alignment row.
6. Project deletion/purge: must wait for or cancel the alignment row and its
   audio cleanup.
7. Cleanup: must not delete the WAV while alignment is queued/claimed.
8. Stuck recovery: may only start a Machine for a queued row whose lease/start
   throttle allows it.
9. Preview/production: one Machine per environment; a preview app must never
   claim production jobs.

### 5. Existing internal/signed route auth style

- User-facing routes use `withVerifiedUser` (`lib/auth/routeHandler.ts:13-32`),
  which calls `requireVerifiedUser` (Supabase SSR session) and returns 401.
- Admin/server code uses `createAdminClient()` with the service-role key in
  `lib/supabase/admin.ts:4-17` (server-only, never sent to the browser).
- The only existing internal Edge route is `cleanup-expired-media`; it checks
  `Authorization` against a constant-time compare with `CLEANUP_SECRET`
  (`supabase/functions/cleanup-expired-media/index.ts:82-93`) and reads its URL
  and key from Vault (`supabase/migrations/20261003000002_harden_security_and_cleanup.sql:143-180`).
- There is no existing HMAC route. Run B should add
  `X-Aligner-Timestamp` + `X-Aligner-Signature` verification with the fixed
  vectors in `workers/aligner/tests/fixtures/signing_vectors.json`.
- Vercel functions run in `bom1` (`vercel.json:1`).

## A1/A2/A3 test and run results

Offline suite (run from `workers/aligner` with `python -m pytest`):

```
93 passed, 2 skipped
```

Skips:

- `tests/test_runner.py::test_real_sigterm_sets_stop_flag` — skipped on Windows
  because POSIX signal delivery is not available; the same path is covered by
  the injected stop-flag test.
- `tests/test_golden.py::test_golden_alignment_against_owner_result` — skipped
  without `ALIGNER_GOLDEN_AUDIO`; it was run separately (below).

Golden run (Linux image, Docker Desktop on Windows; model
`MahmoudAshraf/mms-300m-1130-forced-aligner` at the pinned revision, fp32,
CPU):

```
{"words":200,"maxDiff":0.02,"p95Diff":0.0,"within0.04":1.0}
worst diff=0.0200 word='තෝරගන්න.' start=69.160 end=73.380
all other 199 words diff=0.0000
```

- 200/200 words returned.
- Max absolute start/end difference: **0.0200 s** (threshold 0.08).
- 95th percentile: **0.0000 s**; **100%** of words within 0.04 s.
- The only non-zero word is the known last-caption tail artifact (its end is
  the audio end).
- Worker did not edit any time; `tailStretched` is metric-only.

Bench on the same 73.375 s file (Docker Desktop, 12 host CPUs; **not** a Fly
Machine):

```
{"alignCallSec":41.065,"alignSec":0.071,"audioSec":73.375,"emissionSec":40.898,"modelLoadSec":5.5,"peakRssMb":2691.9,"tailStretched":true,"threads":12,"words":200}
```

The Colab reference was 113.7 s emissions / 31 s load / 0.1 s alignment /
2.9 GB on one CPU thread. The Docker numbers are only a sanity check; the Fly
`shared-cpu-2x` numbers must be measured with `bench` there.

Docker image build:

- `docker build` from `workers/aligner/` succeeded after the review fixes below.
- Image size: **4.42 GB** (`docker images` reports `4.42GB`).
- Cached rebuild: 1.9 s. Full build step times from the build log: pip install
  107 s, model bake 58.6 s, image export 66.9 s (total roughly 4–5 minutes).
- The build's two smoke checks pass (model loads from `/opt/model`; mixed
  Sinhala/English text returns one token per word). The owner's assertion of 6
  words was wrong for a 7-word sentence; it now compares against
  `len(source.split())`.
- The builder stage needed `build-essential` because `ctc-forced-aligner`
  compiles a small C++ extension. Without it the Linux build also fails at the
  wheel step.

Image file review changes (only real mismatches):

1. `Dockerfile` builder: added `build-essential` to the `apt-get install` line
   (the package builds a C++ extension; Git alone is not enough).
2. `Dockerfile` smoke test: changed `assert len(words) == 6` to
   `assert len(words) == len(source.split())` (the sentence has 7 words).
3. No changes to `fly.toml` or `.dockerignore` were needed; paths, env names,
   module name (`aligner_worker.runner`) and the pinned revision already match
   the worker.
4. `bench.py` now defaults `--model-dir` to `ALIGNER_MODEL_DIR`, so the baked
   `/opt/model` is used inside the image without an extra flag.

## Not verified

- No Fly app, secret, Machine, region or Machines API call was created. No
  `fly` command was run.
- Fly start/stop behaviour, boot time, `shared-cpu-2x` throughput and cost were
  not measured. The Docker bench is not a Fly measurement.
- The golden test ran in the Linux Docker image, not in the requested Windows
  `scratch/aligner-venv` (that venv exists, but `ctc-forced-aligner` cannot
  build on this Windows host without Microsoft C++ Build Tools). The offline
  tests ran in that venv; the golden/bench runs used the image's
  `/opt/venv`.
- The Vercel endpoints, HMAC receiver, enqueue path, UI progress and cleanup
  changes do not exist yet; they are Run B work.
- The 4-minute benchmark on Fly was not run (it needs a Fly Machine and audio
  upload).
- No TypeScript tests were added or changed, so Run B must validate the signing
  vectors and all new routes from the TypeScript side.

## PLAN for Run B (no code in this run)

### 1. Enqueue and Machine start

- Enqueue from the same server path that has just completed the transcription
  RPC (after `complete_transcription_job` returns success), not inside the
  browser and not before the transaction commits.
- Insert one `alignment_jobs` row (section 2) in `queued` state with the exact
  word snapshot and the stable word ids. Do this only when
  `ALIGNER_ENABLED=true`.
- After the DB insert, call the Fly Machines API `start` endpoint with a short
  timeout (recommended 2 s) and fire-and-forget semantics (`after()` or an
  unawaited fetch that is never allowed to throw into the response). The
  transcription response must return whether or not the start call succeeds.
- Treat “already started” / 409 as success. A failed start leaves the row
  `queued`; the stuck-job sweeper retries. Never retry inside the request.
- If the transcription job is retried, create a fresh alignment row (or reset
  the existing one) with a new snapshot and bump a generation/attempt field.

### 2. Alignment job storage

Recommended: a new `public.alignment_jobs` table, 1:1 with
`transcription_jobs`, not more lifecycle state on the transcription row.

Suggested columns:

- `id uuid pk`, `transcription_job_id uuid unique not null`, `project_id`,
  `owner_id`
- `status text check in ('queued','claimed','completed','failed','cancelled','expired')`
- `attempt_count int not null default 0`,
  `attempt_token_hash text` (SHA-256 of the opaque token; never store the token)
- `lease_owner text`, `lease_expires_at timestamptz`
- `worker_id text`, `model text`
- `word_snapshot jsonb` (ids + text in audio order),
  `result_words jsonb` (validated times, for idempotent merge)
- `requested_at`, `started_at`, `completed_at`, `updated_at`
- `metrics jsonb`, `failure_code text`, `failure_message text`
- `start_attempt_count int`, `start_last_attempt_at timestamptz`
- `audio_delete_after timestamptz` or rely on the transcription job cleanup
  columns; keep one owner of the cleanup flag.

Claim rules: `status='queued'` or (`status='claimed'` and
`lease_expires_at < now()`); `FOR UPDATE SKIP LOCKED`; issue a random opaque
token, store only its hash, set `lease_expires_at = now() + 900 s`, increment
`attempt_count`. Cap attempts (recommend 3) and fail closed with
`alignment_failed` while keeping Gemini times.

### 3. Audio retention

- Today the WAV is deleted immediately by `cleanupNow`
  (`lib/transcription/executor.ts:575-580`). Change the transcription completion
  path: when `ALIGNER_ENABLED` and an alignment row exists, do **not** enqueue
  storage cleanup yet; set an alignment deadline (recommend 30 min) on the
  alignment row and leave `cleanup_pending=false` until alignment is terminal.
- `complete`/`fail` of the alignment job should atomically set the alignment row
  terminal and enqueue the existing storage cleanup (same
  `cleanup_pending`/`cleanup_claim_token` mechanism) so the Edge function and
  cron can delete it.
- Add a guard to `claim_pending_storage_cleanup` and `cleanup_expired_jobs`:
  skip a transcription job while an alignment row is `queued` or `claimed` and
  `now() < alignment_deadline_at`. After the deadline, mark the alignment
  `expired` and let cleanup proceed.
- Keep `expires_at` (23 h) as the outer safety net. Do not reduce it.
- The storage budget reservation is released only when cleanup succeeds, as it
  is now.

### 4. Claim / complete / fail routes

Implement in the existing server-only style (`lib/supabase/admin.ts` service
role plus a new HMAC verifier in `lib/`), not with user cookies.

- `POST /api/internal/aligner/claim`: verify HMAC and timestamp (±300 s),
  read `{ workerId, model }`, atomically claim one queued/expired-lease row,
  return `{ job: null }` or the exact payload in the task prompt (jobId,
  attemptToken, leaseSeconds, language, audio signed URL, words).
- `POST /api/internal/aligner/complete`: verify HMAC; hash the attempt token and
  compare; require `status='claimed'`, lease valid, project not deleting,
  transcription job still completed; validate the word list (ids exactly the
  snapshot, finite, 0 ≤ start ≤ end ≤ duration + 0.05, non-decreasing starts);
  only then write `result_words` and merge into `result_document`. Return 409
  when the lease is stale or the job/project is gone, 410 when deleted; never
  write in those cases.
- `POST /api/internal/aligner/fail`: same fencing; store the generic code and
  message, set terminal `failed`, release the lease, enqueue audio cleanup.
- Every route uses `Cache-Control: no-store`, logs ids/counts/codes only, and
  never logs the body, URL, token or caption text.
- A 409/410 from complete/fail is final for the worker; it logs and claims again.

### 5. Stuck-job recovery

- Vercel cron (or the existing scheduled function pattern) every minute:
  atomically select queued rows where `requested_at < now() - 60 s` and
  `start_attempt_count < 3` and `start_last_attempt_at < now() - 60 s`.
- Increment the start counters and call Fly `start` with the same 2 s timeout.
  Rate-limit per job (3 starts per 10 minutes) and globally (one start per
  instance per minute) so a broken Machine cannot spin the API.
- If the Machine is already running, the start is a no-op. If the API is down,
  the queue stays; the UI keeps Gemini timing.
- After the alignment deadline, mark `expired`, keep Gemini timing and enqueue
  audio cleanup.

### 6. Merge into `result_document`

- New per-word `timingSource` value: **`"aligned"`**. Extend
  `TimedWord.timingSource` in `lib/captions/document.ts` (Run B) and set it only
  on words whose times came from this job. Keep the existing
  `approximate|provider|manual` values intact for old documents.
- Stable ids: add `id` to each word in `result_document` when it is first
  stored (`c<captionNumber>w<wordNumber>`), and make
  `fromTranscriptionResult` use those ids instead of a fresh random id. Without
  this, id-based merge is impossible; this is the one required app-side
  contract change.
- Merge rule: build a map from the alignment row's `word_snapshot`; for each id
  that still exists in the current document, write `startMs/endMs` (seconds ×
  1000, rounded) and `timingSource="aligned"`. Skip ids that no longer exist.
  Do not compare text and do not insert/delete words.
- Safest simple rule for a word the user already hand-edited: **skip any word
  whose current `timingSource === "manual"`**. Manual edits win; the rest are
  aligned. (This is the recommendation; see open decisions.)
- Caption start/end: `startMs = first word start`, `endMs = last word end` for
  cues that contain aligned words, as the owner confirmed. Do not let captions
  overlap; if a gap remains between captions, keep it (recommended) or apply a
  hold (open decision).
- Tail guard: clamp `endMs` to the audio duration (never let a document end
  past duration; the current validator rejects that), but keep the measured
  last-word end when it equals duration and set `tailStretched` from the
  worker metric. Do not shrink or redistribute the last word.
- Re-check `validateDocument` after merge; on any failure leave the document
  unchanged and mark the alignment failed (`validation_failed`), preserving
  Gemini timing.

### 7. Progress state in the UI

- Expose alignment state on the job/status response and the editor: `queued`,
  `aligning` (claimed), `aligned`, `alignment_failed`, `cancelled`.
- The editor opens immediately with Gemini times and shows a small non-blocking
  “Aligning word timings…” state while the alignment job is queued/claimed.
  Polling the existing job status (or a small alignment status endpoint) is
  enough; no new realtime channel is required.
- When the merge completes, refresh the document without discarding unsaved
  local edits: re-fetch the project/document, merge only non-manual words, and
  keep the current selection/playhead. If the user is actively editing a word,
  skip that word.
- On failure, show a short non-blocking message and keep Gemini timing.

### 8. Failure table

| Failure | Behaviour | Result |
| --- | --- | --- |
| Fly API down | Enqueue stays `queued`; stuck sweeper retries with backoff; transcription response already returned | Gemini timing stays, nothing is lost |
| Machine will not start | Same; after max start attempts send a Sentry event and keep the row queued until the deadline | Gemini timing stays, nothing is lost |
| OOM | Worker posts `oom`; alignment row `failed`; audio cleanup enqueued | Gemini timing stays, nothing is lost |
| Timeout / crash | Worker posts `timeout` or the lease expires; retry up to the attempt cap, then `failed` | Gemini timing stays, nothing is lost |
| Invalid result | Server rejects count/times/order; no merge; `validation_failed` | Gemini timing stays, nothing is lost |
| Deleted project | Claim/complete/fail is fenced by `deletion_requested_at`; 409/410; no write; cleanup proceeds | Gemini timing stays, nothing is lost |
| Cancelled transcription | Alignment is cancelled/fenced; late complete gets 409/410 | Gemini timing stays, nothing is lost |
| Machine idle / stopped | Next enqueue starts it; queued work is not lost | Gemini timing stays, nothing is lost |

### 9. Flags and Sentry categories

Flags (default off/secure):

- `ALIGNER_ENABLED` — default `false`; the only switch that allows enqueue/start.
- `FLY_API_TOKEN`, `FLY_ALIGNER_APP`, `FLY_ALIGNER_MACHINE_ID` — server-only.
- `ALIGNER_SHARED_SECRET` — same value as the Machine secret.
- Optional tuning: `ALIGNER_START_TIMEOUT_MS` (2000),
  `ALIGNER_STUCK_AFTER_SEC` (60), `ALIGNER_MAX_START_ATTEMPTS` (3),
  `ALIGNER_LEASE_SECONDS` (900), `ALIGNER_ALIGNMENT_DEADLINE_SEC` (1800).

Sentry categories (fixed codes, no text/URLs/tokens):

- `aligner_start_failed`, `aligner_claim_rejected`,
  `aligner_complete_fenced`, `aligner_validation_failed`,
  `aligner_timeout`, `aligner_oom`, `aligner_stuck`,
  `aligner_merge_failed`, `aligner_golden_drift`.

### 10. Test list for Run B

- Reuse `workers/aligner/tests/fixtures/signing_vectors.json` in TypeScript:
  each vector verifies, tampered body/path/method fails, ±301 s fails.
- Claim: empty queue; one job; payload shape; 401/403 final; stale lease
  reclaim; deleted project returns no job.
- Complete: happy merge by id; missing id skipped; manual word skipped; wrong
  count/times rejected; stale attempt/lease 409; deleted project 409/410;
  double complete idempotent.
- Fail: code mapping; 409/410 final; no write after deletion/cancel.
- Enqueue: only after completion; flag off does nothing; Fly start timeout never
  blocks; already-running start is safe; retry/reset on transcription retry.
- Retention: WAV survives while alignment queued/claimed; cleanup after
  complete/fail; deadline expiry cleans up; storage budget released.
- Stuck recovery: 60 s trigger, rate limit, max attempts, no duplicate starts.
- Merge: caption first-word start/last-word end; no overlap; tail clamp; document
  validation after merge; aligned `timingSource`; manual edits preserved.
- UI: progress states, failure banner, no editor block.
- Regression: existing transcription tests still pass; no text logged; no
  secrets in logs.

### 11. Owner manual steps

1. Build and push the image from `workers/aligner/` (commands in
   `docs/fly-aligner-worker.md`; check `--help` first).
2. Create the Fly app and set `ALIGNER_SHARED_SECRET` and `ALIGNER_API_BASE`.
3. Run `fly platform regions`, choose the closest to `bom1` and Supabase, and
   update `primary_region` if needed.
4. Create exactly one Machine with `shared-cpu-2x` / 4 GB, restart policy `no`,
   no services, never `--rm`; record its id.
5. Set the Vercel env names; keep `ALIGNER_ENABLED=false` until Run B is
   deployed and tested.
6. Run `bench` on a throwaway Machine with the sample and a 4-minute file;
   record `peakRssMb` and `emissionSec`; pick the final size.
7. Enable the flag for one test project, verify the editor shows aligned word
   times, then enable for normal use.
8. Keep the previous image tag for rollback.

### 12. Cost formula

```
jobSeconds ≈ downloadSec + modelWaitSec + emissionSec + alignSec + overhead
costPerJob ≈ (bootSec + jobSeconds + ALIGNER_IDLE_EXIT_SEC) × pricePerSecond
monthly ≈ jobsPerDay × 30 × costPerJob
```

`pricePerSecond` comes from Fly's pricing page for the chosen VM size; it is
intentionally not hard-coded. At about five videos a day, boot + idle tails
matter; the worker exits after 10 idle seconds by design.

### 13. Open owner decisions

1. **Region**: `bom` (closest to `bom1` and Supabase `ap-south-1`) vs the
   current `sin`. Recommendation: `bom` if available; otherwise `sin` after a
   measured network check.
2. **Gap between captions**: keep the natural gap (recommended; matches the
   owner-confirmed first-word/last-word result) or hold the previous caption
   until the next starts. Recommendation: no hold.
3. **Tail guard**: clamp to duration only and flag `tailStretched`
   (recommended) or shorten the last caption. Recommendation: clamp only; do
   not redistribute.
4. **Stable word ids in `result_document`**: required for id-based merge.
   Recommendation: add `c<n>w<n>` ids and use them in `fromTranscriptionResult`.
5. **Manual edits during alignment**: skip manual words (recommended) or
   overwrite them. Recommendation: skip.
6. **Alignment deadline / audio retention**: 30 minutes recommended; then fail
   and clean up. Shorter is cheaper but may lose slow jobs.
7. **Enable for all videos or opt-in**: recommendation: enable after one
   successful production test; five jobs/day is the assumed load.
8. **Final Machine size**: wait for the Fly `bench`; start at shared-cpu-2x /
   4 GB. Compare only if throttling is measured.
9. **Preview environment**: separate Machine + secret (recommended) or keep
   `ALIGNER_ENABLED=false` in preview until Run B supports it.
10. **Retry cap**: 3 alignment attempts recommended, then keep Gemini times.
