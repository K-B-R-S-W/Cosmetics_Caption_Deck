# Phase 2 Checkpoint 1 evidence

Recorded 2026-10-15. Owner-supplied live results are identified as such. No
credential values, signed URLs, private object paths, or Vault values belong in
this file.

## Checkpoint commits

- `92b216c` — security: remove tracked secrets and gate live tests
- `98fa794` — security: make transcription spike prototype inert
- `79fbe4a` — security: harden profile creation privileges
- `3a78d2d` — fix: make storage cleanup retryable
- `b337aaf` — security: sanitize spike executor errors
- `c2a5b58` — security: add safe executor failure context
- `7fecc05` — security: restrict executor upstream status
- `9d281b0` — security: add report-only content security policy
- `e268618` — test: add production CSP violation gate
- `b2f8fb0` — test: capture shell visual baselines
- `464e54e` — refactor: move UI components off styled-jsx
- `c883340` — refactor: move editor components off styled-jsx
- `0f83143` — refactor: move pages off styled-jsx (home buttons now styled)
- `f5d5dae` — fix: align scrubber thumb and password toggle
- `133e0fd` — fix: disable scrubber until a video is loaded
- `c8de8e1` — fix: use production CSP in Preview
- `4468f32` — feat: enforce CSP in deployed builds
- `cd8d923` — feat: build accessible login shell
- `46861df` — fix: keep login form ids unique
- `8b92978` — feat: add editor shell states and accessible UI
- `ba5054b` — fix: verify error boundary recovery

The SHA of the commit containing this evidence file cannot be embedded in that
same commit without changing the SHA. Obtain it with `git rev-parse HEAD` after
Commit 6 is created; the handoff report records it.

## Database migration and verification evidence

Owner-provided `supabase migration list` result: all seven original Phase 2
migrations plus `20261014080709` and `20261014082501` are applied to the dev
project.

Owner-provided result from
`supabase/verification/checkpoint1_readonly.sql`: every pass/fail-style check
reported `PASS`; cleanup retry queue counts were `pending: 0`, `due: 0`, and
`operator_alerts: 0`.

Owner-provided opted-in live test result: 28 passed and 1 skipped. The skipped
test was the five-fixture deployed Preview executor gate.

## Five WAV fixtures

The five required files exist locally under `tests/fixtures/`, match the names
used by `tests/platform-spike.test.ts`, are 7,680,124 bytes each, and are
ignored/untracked as required.

- `fixture_4min_1.wav`: SHA-256 `0BF8BB284B746AA9C806563A418F0C067CE3283538C47676A187631DF5070B49`
- `fixture_4min_2.wav`: SHA-256 `0451D04ACE3EA69B0003715B5D019F0839578FE394FF918283E3CD8B4017601B`
- `fixture_4min_3.wav`: SHA-256 `D11826D3223C46197FEEF220413E3342247AF81588F2543EAD94CAA24816FD69`
- `fixture_4min_4.wav`: SHA-256 `4C45A1F7D20104D648B9282E52FD1F001B2CCC139EA4C335F348F1F5756F1A00`
- `fixture_4min_5.wav`: SHA-256 `290E878C522974CA4EC960B185952507F779BB8D874B4140CFDFCB7885329003`

Provenance is not confirmed. The ignored script
`scratch/build_all_5_fixtures.mjs` does **not** generate these WAV files: it
currently writes `fixture_4min_1.m4a` through `fixture_4min_5.m4a` from encoded
packets in three source videos. No repository file identifies the generator of
the five PCM WAV files.

**PENDING (owner action):** identify or provide the actual WAV generator and
record its source inputs and invocation here. Reconfirm the files afterward
with:

```powershell
Get-FileHash tests/fixtures/fixture_4min_*.wav -Algorithm SHA256
```

## CSP and visual status

Production builds, including Vercel Preview and Production, send an enforced
`Content-Security-Policy` header. Development sends
`Content-Security-Policy-Report-Only`. Production and Preview policies are the
same apart from their per-request nonces. The exact production kill switch is
`CSP_MODE=report-only`.

On 2026-10-15, `npm run test:csp` passed its one production-build test with
zero `securitypolicyviolation` events and zero unexpected CSP console messages.
It covered the core routes, production 404s for development probes, login
validation and shell failure, editor media interaction, and MP4 export.

- Login, light and dark: approved by owner.
- Editor states: **PENDING (owner action)** — visually review and approve the
  saved light/dark editor-state screenshots before closing the checkpoint.

## Known gaps

1. recover_stale_leases marks jobs timed_out without scheduling storage deletion, and the executor ignores the result of its own storage remove(). Required in Step 7: route terminal jobs through cleanup_pending.
2. The one-hour abandoned-job cutoff in cleanup_expired_jobs differs from the plan's 23-hour rule. Decide in Step 6.
3. cleanup_claim_token is readable by job owners through their own row. Restrict later with column-level privileges.
4. cleanup_operator_alert has no consumer yet. Admin alerts are Phase 5.
5. The spike executor's failure paths do not release reserved quota or delete the audio. Required in Step 7.
6. The spike route ignores the error results of its database writes and the final storage remove(); supabase-js returns errors rather than throwing. Production executor must check every write.
7. Previous/Next caption buttons are enabled once a video loads but no handlers are wired. Wire them in Step 11/12.
8. Next's default runtime error pages use inline styles and render unstyled under enforcement; add app/error.tsx and app/global-error.tsx (in Commit 5b).

Gap 8 is resolved by `8b92978` and its real-boundary recovery contract is
verified by `ba5054b`. The wording is retained verbatim for audit continuity.

## Platform-spike results still required

The executor gate must run against a Vercel Preview built from the final
checkpoint commit. All five runs must succeed and p95 must be no more than 240
seconds.

- Model configured for the next gate: `gemini-3.1-pro-preview`
- Model reported by the executor during the gate: **PENDING (owner action)**
- Sinhala accuracy, timestamp, latency, and cost re-validation for this model:
  **PENDING (owner action)**

- Fixture 1 duration: **PENDING (owner action)**
- Fixture 2 duration: **PENDING (owner action)**
- Fixture 3 duration: **PENDING (owner action)**
- Fixture 4 duration: **PENDING (owner action)**
- Fixture 5 duration: **PENDING (owner action)**
- p50: **PENDING (owner action)**
- p95: **PENDING (owner action)**
- maximum: **PENDING (owner action)**
- Preview deployment commit SHA: **PENDING (owner action)**
- Preview edge region (first `x-vercel-id` segment): **PENDING (owner action)**
- Preview function region (second `x-vercel-id` segment): **PENDING (owner action)**
- Supabase project region: **PENDING (owner action)** — it is not documented in
  the repository; confirm it in the Supabase Dashboard project settings.
- Five-run gate result: **PENDING (owner action)**
- Cron invocation history: **PENDING (owner action)**

## How the owner produces the PENDING evidence

1. Resolve the final checkpoint SHA with `git rev-parse HEAD`, deploy that exact
   revision to Vercel Preview, and record the deployment SHA above.
2. Set `SPIKE_SECRET` in Vercel **Preview only**, never Production. Locally set
   `PREVIEW_URL`, the matching `SPIKE_SECRET`,
   `VERCEL_AUTOMATION_BYPASS_SECRET`, and the live Supabase/Gemini variable
   names documented in `supabase/README.md`. Do not paste their values here.
3. From PowerShell, explicitly opt in and run only the deployed executor gate:

   ```powershell
   $env:RUN_LIVE_DB_TESTS='1'
   $env:RUN_PLATFORM_SPIKE='1'
   npx vitest run tests/platform-spike.test.ts -t "executes five distinct real 16 kHz mono WAV"
   Remove-Item Env:RUN_PLATFORM_SPIKE
   Remove-Item Env:RUN_LIVE_DB_TESTS
   ```

   Record the five wall-clock durations, p50, p95, maximum, failed-run count,
   model actually used, Preview edge region, Preview function region, and gate
   result printed by the test. Also record the Sinhala accuracy, timestamp, and
   cost comparison for that model. Confirm the Supabase project region in the
   Dashboard project settings. This test writes temporary rows and Storage
   objects to the dev project and must be run only by the owner.
4. In the Supabase SQL Editor, run this read-only Cron history query and record
   the newest relevant invocation rows without copying secrets or request
   payloads:

   ```sql
   select
     jobid,
     runid,
     status,
     start_time,
     end_time,
     extract(epoch from (end_time - start_time)) as duration_seconds
   from cron.job_run_details
   order by start_time desc
   limit 10;
   ```

5. Visually review the editor shell/state screenshots in both light and dark
   themes and replace the editor approval line above with the owner decision.
