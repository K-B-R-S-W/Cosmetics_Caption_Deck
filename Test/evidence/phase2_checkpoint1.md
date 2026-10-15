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
- `f3fba3a` — fix: single Sign in action on the home page
- `0aaec1b` — feat: add atomic transcription reservation schema
- `8687753` — feat: add protected transcription reservation endpoint
- `9d39a4a` — test: cover atomic reservations and signed uploads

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
2. The one-hour abandoned-job cutoff in cleanup_expired_jobs differs from the plan's 23-hour rule. Decide in Step 6. **Implemented in Step 6; live verification pending (owner action).** The new migration uses 82800 seconds (23 hours), with a separate 8100-second active upload slot and same-user supersession for stale reserved/uploading jobs only.
3. cleanup_claim_token is readable by job owners through their own row. Restrict later with column-level privileges. **Implemented in Step 6; live verification pending (owner action).** The new migration replaces table-wide owner SELECT with an explicit safe-column grant that excludes cleanup claims, object paths, leases, and internal capacity state.
4. cleanup_operator_alert has no consumer yet. Admin alerts are Phase 5.
5. The spike executor's failure paths do not release reserved quota or delete the audio. Required in Step 7.
6. The spike route ignores the error results of its database writes and the final storage remove(); supabase-js returns errors rather than throwing. Production executor must check every write.
7. Previous/Next caption buttons are enabled once a video loads but no handlers are wired. Wire them in Step 11/12.
8. Next's default runtime error pages use inline styles and render unstyled under enforcement; add app/error.tsx and app/global-error.tsx (in Commit 5b).

Gap 8 is resolved by `8b92978` and its real-boundary recovery contract is
verified by `ba5054b`. The wording is retained verbatim for audit continuity.

## Step 6 implementation status

The atomic reservation migration, protected Route Handler, offline tests, and
opt-in live suite are committed. The approved configuration is 1,000,000,000
bytes of project Storage, an 800,000,000-byte application budget, a 16 MiB WAV
ceiling, five new reservation keys per 60 seconds, an 8100-second active upload
slot, 82800-second orphan retention, and unlimited daily job/byte quotas while
usage counters continue to be recorded.

**PENDING (owner action):** run the pre-apply legacy-object verification,
apply migration `20261015064700_phase2_step6_atomic_reservation.sql`, then run
the opted-in Step 6 and tenant-isolation live suites. Until those results are
recorded, Known gaps 2 and 3 are implemented in code but not live-verified.

## Executor gate: five 4-minute fixtures (2026-10-15)

**Result: PASS.** All five runs returned HTTP 200. Client wall-clock latency was
p50 54.93 s, p95 211.05 s, and maximum 211.05 s against the 240 s threshold.
With five runs, p95 equals the slowest run.

- Model: `gemini-3.1-pro-preview`. This is a Preview model, so it can change or
  be retired on short notice; `GEMINI_MODEL` remains configurable.
- Deployed commit: `3979ef2` (Vercel Preview of `spike/step4`). Git confirms
  this commit exists and is an ancestor of the current branch.
- Gate code commit: `4487ba9`.
- Edge region: `sin1` (first `x-vercel-id` segment).
- Function region: `iad1` (second `x-vercel-id` segment).
- Supabase project region: **PENDING (owner action)**.
- Format: 16 kHz mono 16-bit PCM WAV, 7.68 MB per 240 s fixture, recombined
  from two source recordings (ABA, BAB, AAB, BBA, ABB).
- Preflight: HTTP 409 with `EXECUTOR_JOB_CLAIM_FAILED` for a fake job ID. This
  proves the executor was reachable and `SPIKE_SECRET` matched.

| Fixture | Client wall-clock ms | Download ms | Gemini ms | DB write ms | Server total ms | Captions |
|---|---|---|---|---|---|---|
| `fixture_4min_1.wav` | 211052 | 2850 | 204161 | 2841 | 210547 | 40 |
| `fixture_4min_2.wav` | 36394 | 3240 | 28972 | 2817 | 35714 | 84 |
| `fixture_4min_3.wav` | 54926 | 2867 | 49335 | 1569 | 54418 | 49 |
| `fixture_4min_4.wav` | 25573 | 2284 | 19811 | 2215 | 24910 | 24 |
| `fixture_4min_5.wav` | 82466 | 2751 | 76586 | 1969 | 81954 | 63 |

### Observations

- Run 1 spent 204 s in Gemini, compared with 20 to 77 s for runs 2 to 5 on
  same-length audio, so Gemini latency varied by about 10x.
- Download time was 2.3 to 3.2 s per run. Database-write time was 1.6 to 2.8 s
  per run.
- `app/api/transcribe/executor/route.ts` declares `maxDuration = 300`, so the
  slowest 211.05 s client wall-clock run had about 90 s of headroom.

This gate measures latency only. Sinhala and English accuracy, timestamps, and
cost on `gemini-3.1-pro-preview` remain unvalidated for Phase 4. Phase 0
measurements used `gemini-2.5-flash`.

Optional follow-up, not performed: run a second gate on `gemini-3.5-flash` for
comparison.

## Cron history proof (owner-supplied, Supabase SQL Editor, 2026-10-15)

- `hourly-audio-cleanup` had eight consecutive succeeded runs at 22:00 and
  23:00 UTC on 2026-10-14, then 00:00, 01:00, 02:00, 03:00, 04:00, and 05:00
  UTC on 2026-10-15. Each started within one second of the hour, with no gaps.
  The run IDs were 3533, 3546, 3559, 3572, 3585, 3598, 3611, and 3624.
- `net._http_response` retained six hourly-trigger response rows: IDs 286
  through 291, covering 00:00 through 05:00 UTC. All had `status_code` 200,
  `timed_out` false, and no `error_msg`. The older 22:00 and 23:00 responses
  were no longer retained, so their HTTP outcomes could not be checked from
  this retained-response evidence.
- `recover-stale-leases` ran every five minutes without gaps, and every listed
  run succeeded. Runs 3617 through 3628 covered 04:25 through 05:15 UTC, with
  durations from 0.005 to 0.088 seconds.
- `cleanup_run_history` corroborates the hourly trigger: the
  `edge_storage_cleanup` row at 05:00:03 UTC on 2026-10-15 was `completed`,
  reported `items_processed` 0, and had no error. It landed three seconds after
  the 05:00 Cron trigger, linking that Cron run to the Edge Function's own
  result.
- `lease_recovery` history rows every five minutes from 04:35 through 05:15 UTC
  were all `completed`, with `items_processed` 0 and no error.

Cron `succeeded` means the scheduled SQL ran. An HTTP 200 proves that the Edge
Function answered; it does not prove that any object was deleted. Deletion
behavior is covered by the live cleanup tests recorded above. Zero processed
items means that nothing was expired during the observed history window.

No response bodies, headers, payloads, URLs, secrets, or `error_details`
content are recorded here.

## Step 4 evidence still required

- Supabase project region: **PENDING (owner action)**.

Step 4 is still open only for the Supabase project region.

## How the owner produces the PENDING evidence

1. Confirm the Supabase project region in the Dashboard project settings and
   replace the pending entry above. Do not copy credentials or project secrets.
2. Visually review the editor shell/state screenshots in both light and dark
   themes and replace the editor approval line above with the owner decision.
