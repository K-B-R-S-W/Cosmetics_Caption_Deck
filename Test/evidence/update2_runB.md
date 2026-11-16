# Update 2, Run B evidence — aligning the worker to the editor

Date: 2026-11-16
Scope: `lib/aligner/**`, the four new routes, one migration + rollback + verification,
the transcription enqueue path, the caption document/apply command, the editor
polling/indicator, `.env.example`, `docs/fly-aligner-worker.md`, this file, and
the tests next to them. No worker, provider, package.json, lockfile, existing
migration, completion RPC or deletion RPC was changed.

## B0 — read-only audit

### 1. Test, typecheck, lint and migration tests

From `package.json`:

- `npm test` → `vitest run` (unit/component tests, jsdom only where a file opts in).
- `npm run typecheck` → `tsc --noEmit`.
- `npm run lint` → `eslint . --max-warnings=0`.

Migrations are not executed by the tests. Existing text-contract tests read the
SQL files and assert shape/grants, for example:

- `lib/security/executorLifecycleMigration.test.ts`
- `lib/security/phase5ProjectDeletionMigration.test.ts`
- `lib/security/storageCleanupMigration.test.ts`

Run B adds the same style in `lib/aligner/migration.test.ts`.

### 2. Transcription completion and cleanup

- `lib/transcription/executor.ts`:
  - `cleanupNow` is defined at line 247.
  - The completion RPC is called through the injected `complete` dependency and
    its result is inspected at lines 581-609.
  - The fresh-completion branch is `outcome_code === "COMPLETED"`; the replay
    branch is `ALREADY_COMPLETED` at line 215.
  - Before Run B, immediate cleanup was the only path. Now the enqueue RPC runs
    between the fresh-completion check and `cleanupNow` (lines ~586-609); an
    enqueued job skips immediate cleanup and the alignment terminal state owns
    it. The own-key variant uses the same executor path; the RPC name differs
    only in `lib/transcription/supabaseExecutor.ts` around line 189
    (`complete_own_transcription_job` vs `complete_transcription_job`).
  - Audio duration is `wav.durationSeconds` from the claimed job's
    `audio.durationSeconds`; the enqueue limit is checked against
    `ALIGNER_MAX_AUDIO_SEC`.
- `app/api/transcription/jobs/[jobId]/finalize/route.ts` is the only place that
  schedules a Fly start. It uses `after()` (the same Next API already used by
  `lib/monitoring/server.ts:2,37`) and only when the executor body says
  `alignmentEnqueued` and `alignmentStart`.

### 3. Editor word derivation and stored result compatibility

- `lib/captions/document.ts:598` `recalculateApproximateWords` derives estimated
  times from whitespace tokens.
- `lib/captions/document.ts:656` `fromTranscriptionResult` uses
  `resolveTranscribedWords(caption.t, ...)` for model-timed captions, otherwise
  `recalculateApproximateWords`. Either way the texts are the whitespace tokens
  in caption order; Run B therefore builds the snapshot from the same tokens.
- Run B assigns deterministic ids `c<i+1>w<j+1>` after the existing derivation,
  so cue ids keep their old factory behaviour and only word ids become stable.
- `lib/transcription/client.ts:268` `parseCaptions` and
  `lib/transcription/captionResult.ts` validators are unchanged. The stored
  `result_document` shape is unchanged; no migration mentions `timingSource`.

### 4. Regroup, split, merge and delete ids

- `lib/captions/regroup.ts` fills gaps with
  `recalculateApproximateWords(cue, ..., createId)`, which preserves existing
  provider/manual word objects (and their ids); only approximate gaps are
  recreated. Run B treats `"aligned"` like `"provider"` in the gap-break rule.
- Split creates new cue and word ids; merge/duplicate/delete rebuild cue ids and
  can replace word ids. `applyAlignment` matches by id and skips every id that
  no longer exists, so a split/merge made after loading is left alone.

### 5. Project load, resume and autosave

- `components/editor/EditorClient.tsx` calls
  `resumeLatestTranscription(projectId, ...)` in the project effect around line
  874. `lib/transcription/client.ts:643` implements it from the latest-job route.
- When the result is already completed, the editor either applies it to an empty
  project or offers it for a non-empty project. Run B starts alignment polling
  in that completed branch and after `commitCompletedTranscription`, so a
  reopened project re-fetches the latest job and can apply aligned times without
  re-transcribing.
- Autosave is the existing persistence hook; `applyAlignment` is a normal
  reducer command, so the next autosave persists it like any edit. The command
  skips `manual` and already-`aligned` words, unknown ids, and never changes
  text, selection, playhead, zoom or unsaved edits.

### 6. FK/cascade, cleanup and grants

- `transcription_jobs.project_id` references `projects(id)` and the existing
  cascade chain deletes jobs with their project. `alignment_jobs` uses
  `on delete cascade` for `transcription_job_id`, `project_id` and `owner_id`.
- `cleanup_expired_jobs` and `claim_pending_storage_cleanup` are redefined in
  the new migration with the current bodies plus an alignment guard: they skip
  a job while an alignment row is `queued`/`claimed`, the deadline has not
  passed, the project is not deleting, and the job is not cancelled. After the
  deadline the migration marks the row `expired` and sets the existing
  `cleanup_pending` columns so the existing hourly Edge function deletes the WAV.
- `alignment_jobs` has RLS enabled with no policies and no table grants. New
  functions are `SECURITY DEFINER`, owned by `postgres`, empty `search_path`,
  and granted only to `service_role`, except `get_alignment_status`, which is
  also executable by `authenticated` and checks the project owner.

### 7. `after()`

Next 16.3.8 is installed and `after` is already imported in
`lib/monitoring/server.ts:2` and called at line 37. Run B uses the same API in
the finalize route and the status route.

## Test results

Commands run:

```
npm run typecheck
npm run lint
npm test
```

- Typecheck: passed.
- Lint on the changed paths: passed with `--max-warnings=0`.
- Full unit/component suite: **3645 passed, 54 skipped** (after the BOM fixes;
  the first full run exposed two Windows/BOM and one contention-only timing
  failure, all resolved without changing thresholds). The 54 skips are the
  existing live Supabase/platform/executor tests gated by environment flags plus
  `timestamp-experiment.live.test.ts`; they are unchanged by Run B.
- Flag-off proof: `lib/transcription/executor.test.ts` →
  `flag off keeps the exact immediate-cleanup path and never calls the aligner`.
  It asserts no `alignmentEnqueued`, no enqueue call, and the same
  delete-then-mark-cleanup order as before.
- New route tests cover claim empty/payload/bad signature/oversized body/signed
  URL failure, complete happy/stale/gone/validation/double-complete, fail
  retry/gone/stale/unknown code, and status none/queued/completed/restart/owner
  scoping/errors.
- Migration text tests cover columns, cascade, RLS/no policies, service-only
  grants, token hash only, deadline/attempt cap, cleanup guards and no
  `result_document` writes.
- `lib/captions/alignment.test.ts` covers apply-by-id, unknown/manual/aligned
  skips, idempotence, cue edges, no overlap, tail clamp, minimum duration,
  regroup, split, undo/redo, 300-word performance, and old/aligned document
  round trips.

## Not verified

- The SQL was **not executed**. No migration was applied to any database; there
  is no Supabase project, RLS, grant, function or trigger execution evidence.
- Nothing was tested against Fly or the Fly Machines API. No `fly` command,
  deployment, Machine, secret or API call was made.
- The Vercel routes were not exercised in a deployed environment; `after()`
  production scheduling and Deployment Protection visibility are unit-tested
  only through injected functions.
- Signed audio URL creation was mocked; Supabase Storage signing and bucket
  permissions were not exercised.
- The editor flow was not run in a browser. Polling, apply and the indicator are
  covered at hook/component/reducer level only.
- Preview has no Machine; its `ALIGNER_ENABLED=false` behaviour is asserted by
  config/flag tests but not deployed.

## Deviations

- `tests/phase5-route-protection.test.ts` is outside the allowlist but had to
  change: it counts every `app/api/**/route.ts` (18 → 22) and asserts every route
  uses `withVerifiedUser`. The three `/api/internal/aligner/*` routes use HMAC
  instead, so the guard now asserts their `readAlignerBody`/`alignerConfig`
  factory and skips the user-cookie assertion. This is a required guard update,
  not a product change.
- The migration includes an extra service-role helper,
  `get_alignment_job_context`, so the complete route can validate ids and times
  against the stored snapshot before calling `complete_alignment_job`.
- `get_alignment_status` takes `p_user_id` explicitly because the status route
  uses the admin client after `withVerifiedUser`; the SQL still scopes by the
  project owner.
- `applyAlignment` skips a cue entirely when the clamped cue cannot fit its
  words without moving manual words; this is safer than changing manual times.
- No project-document version bump: the version is not referenced by SQL, the
  decoder accepts the widened `timingSource` union, and old documents still
  round-trip. `lib/projects/projectDocument.test.ts` now round-trips an aligned
  document and still keeps the existing version.

## Known behaviours for the owner

- A reopened project with a completed latest job starts one alignment poll. If
  the row is already completed, the times apply once (idempotent) and manual
  words stay untouched.
- If a word is reset to approximate timing after an alignment was applied, a
  later reopen can re-apply aligned times for that word because its source is no
  longer `manual`/`aligned`.
- If the user splits or merges a cue after loading, the new word ids do not
  match the snapshot; those words are skipped.
- Captions keep the natural gap (no hold); a cue with aligned words takes the
  first word start and last word end. Ends are clamped to the video duration and
  neighbours; a too-short cue is expanded to 300 ms.
- With the flag off, a project with no alignment row causes up to four `none`
  status requests from the editor poll (one plus three retries), then silence.
- The worker's last-word `tailStretched` metric is stored in `metrics` and is
  never used to edit times.

## Owner steps, in order

1. Apply `supabase/migrations/20261116100000_phase6_runB_alignment_jobs.sql`
   with the normal migration process. Run the read-only
   `supabase/verification/phase6_runB_alignment_jobs_readonly.sql` and check the
   output. Keep the rollback file.
2. In Vercel Production, set `ALIGNER_ENABLED=false`,
   `ALIGNER_SHARED_SECRET` (same value as Fly), `FLY_API_TOKEN` (app-scoped
   deploy token), `FLY_ALIGNER_APP=caption-deck-aligner` and
   `FLY_ALIGNER_MACHINE_ID`. Leave Preview without these (or with the flag off).
3. Deploy this commit. Transcription, autosave and the editor must behave as
   before while the flag is off.
4. Build/push the image and create the single Machine from
   `docs/fly-aligner-worker.md`. On Fly set `ALIGNER_API_BASE` to the stable
   Production domain and keep `/api/internal/aligner/*` outside Deployment
   Protection.
5. Temporarily set `ALIGNER_ENABLED=true` for one test project/account,
   transcribe the sample, open the editor, wait for “Aligning word timings…” to
   finish, verify the word times and undo once. Check the job log line has no
   caption text or URLs.
6. Turn the flag on for normal use (or back off at any time; in-flight rows
   expire in 30 minutes and the existing hourly cleanup deletes their audio).
