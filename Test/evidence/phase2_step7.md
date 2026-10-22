# Phase 2 Step 7 evidence

## Phase 2 closeout evidence recorded 2026-10-20

- Step 6 opt-in live suites (owner run about 10:45 UTC / 16:15 local with
  `RUN_LIVE_DB_TESTS=1`): `tests/reservation-live.test.ts` and
  `tests/tenant-isolation.test.ts`; 2 files, 21 tests passed, 0 failed, 0
  skipped.
- Owner-reported, no measurements recorded: Auto/2/3/4/5 word-grouping modes
  behaved correctly in the browser with undo.
- Owner-reported, no measurements recorded: Preview and MP4 export passed for
  a 9:16 mostly-Sinhala phone video, a 16:9 video with music, an iPhone `.mov`,
  and a near-four-minute video.
- Owner-reported, no measurements recorded: cue alignment was verified by ear
  at an early, middle and late cue.
- Owner-approved: refreshed editor empty/loaded snapshots in light, dark,
  desktop and mobile, plus timeline and waveform snapshots.

These closeout facts do not constitute Step 7 acceptance. **Owner sign-off:
PENDING (owner action).** Every other existing PENDING field in this document
remains PENDING (owner action).

Status: **PARTIAL: database, live suite and gate evidence recorded; owner sign-off pending**

This file is an evidence template. Empty fields and `PENDING (owner action)`
labels are not results. Do not paste credentials, cookies, signed upload tokens,
private object paths, response bodies, or Vault values here.

## Migration parity

Result: **PASS**

Command:

```powershell
npx supabase migration list --linked
```

- Local Step 7 migration: `20261015074848_phase2_step7_executor_lifecycle.sql`
- Remote migration entry: all 11 local migrations match the remote, including
  `20261015074848_phase2_step7_executor_lifecycle.sql`.
- Parity conclusion: local and remote are identical as of 2026-10-19.

## Step 7 read-only verification

Result: **PASS**

Command:

```powershell
npx supabase db query --linked --file supabase/verification/step7_readonly.sql
```

- Run date/time UTC: 2026-10-19
- Checks reported: 10
- PASS count: 10
- FAIL/REVIEW rows: none
- Storage capacity reported `reserved_bytes = 33554432`, representing two
  expired manual-test reservations awaiting hourly cleanup.
- Follow-up: **PENDING (owner action)** — confirm `reserved_bytes` returns to 0.

## Opt-in live-suite result

Result: **PASS**

Command:

```powershell
$env:RUN_LIVE_DB_TESTS='1'
npm run test:executor:live
Remove-Item Env:RUN_LIVE_DB_TESTS
```

- Run date/time UTC: 2026-10-19 at about 10:29 UTC (15:59 local)
- Passed: 8
- Failed: 0
- Skipped: 0
- Cleanup confirmation: **PENDING (owner action)**

## Deployed Preview identity

Result: **PARTIAL — deployed SHA and observed regions recorded**

- Preview URL reviewed without recording query strings: **PENDING (owner action)**
- Deployed commit SHA: `40c17ee267f14dadad13b49e5c1974498cdd51b9`
- Deployment environment confirmed as Preview: **PENDING (owner action)**
- Configured Vercel function region: `bom1`
- Observed edge region: `sin1`
- Observed function region: `bom1`

## Authenticated five-fixture executor gate

Result: **PASS**

- Model: `gemini-3.1-pro-preview`
- Deployed commit: `40c17ee267f14dadad13b49e5c1974498cdd51b9`
- All runs observed in function region `bom1`.
- Every run that returned a finalize response reported `cleanupPending: false`.

Command:

```powershell
$env:RUN_LIVE_DB_TESTS='1'
$env:RUN_EXECUTOR_GATE='1'
npm run test:executor:gate
Remove-Item Env:RUN_EXECUTOR_GATE
Remove-Item Env:RUN_LIVE_DB_TESTS
```

| Fixture | HTTP | Terminal status | Download ms | Gemini ms | Parse ms | DB write ms | Cleanup ms | Total ms | Model | Cleanup pending | Edge region | Function region |
|---|---:|---|---:|---:|---:|---:|---:|---:|---|---|---|---|
| `fixture_4min_1.wav` | 200 | completed | 469 | 24971 | 0 | 50 | 367 | 25895 | `gemini-3.1-pro-preview` | false | `sin1` | `bom1` |
| `fixture_4min_2.wav` | 200 | completed | 434 | 9542 | 0 | 44 | 197 | 10243 | `gemini-3.1-pro-preview` | false | `sin1` | `bom1` |
| `fixture_4min_3.wav` | request dropped (`read ECONNRESET`) | completed via poll | not available | not available | not available | not available | not available | not available | `gemini-3.1-pro-preview` | false; settled at 0 ms via poll | **PENDING (owner action)** | `bom1` |
| `fixture_4min_4.wav` | 200 | completed | 509 | 22362 | 0 | 381 | 361 | 23673 | `gemini-3.1-pro-preview` | false | `sin1` | `bom1` |
| `fixture_4min_5.wav` | 200 | completed | 473 | 17054 | 0 | 67 | 157 | 17790 | `gemini-3.1-pro-preview` | false | `sin1` | `bom1` |

### Latency summary

- p50 total over the four response runs: `17790 ms`
- p95 total over the four response runs: `25895 ms`
- max total over the four response runs: `25895 ms`
- Threshold: p95 must be no more than `240000 ms`; **met**.

### Earlier consecutive passing run (Run A)

This run used the same deployed commit. All five fixtures completed by response;
there were no dropped finalize requests.

| Fixture | HTTP | Terminal status | Download ms | Gemini ms | Parse ms | DB write ms | Cleanup ms | Total ms | Edge region |
|---|---:|---|---:|---:|---:|---:|---:|---:|---|
| `fixture_4min_1.wav` | 200 | completed | 605 | 26450 | 1 | 275 | 124 | 27490 | `sin1` |
| `fixture_4min_2.wav` | 200 | completed | 399 | 20694 | 0 | 59 | 127 | 21320 | `sin1` |
| `fixture_4min_3.wav` | 200 | completed | 466 | 17960 | 0 | 53 | 139 | 18752 | `sin1` |
| `fixture_4min_4.wav` | 200 | completed | 481 | 8140 | 0 | 283 | 365 | 9304 | `sin1` |
| `fixture_4min_5.wav` | 200 | completed | 740 | 22814 | 0 | 58 | 106 | 23768 | `sin1` |

- p50 total: `21320 ms`
- p95 total: `27490 ms`
- max total: `27490 ms`
- Completed by response: 5 of 5
- Client-dropped finalize requests: 0

### Cleanup and capacity evidence

- Gate-user `cleanup_pending` rows after both runs: `0`
- Remaining objects under the gate user's Storage prefix, excluding
  `.emptyFolderPlaceholder`: `0`
- Starting `transcription_storage_capacity.reserved_bytes`: `0`
- Ending `transcription_storage_capacity.reserved_bytes`: `0`
- Cleanup errors after both runs: `0`
- Test project deleted: **PENDING (owner action)**
- Test user deleted: **PENDING (owner action)**

### History

Early runs failed with Gemini HTTP 400 because the Preview `GEMINI_API_KEY`
was bad; the key was fixed. Two later runs each had two finalize requests drop
client-side with `read ECONNRESET` while the server completed the jobs. The gate
pass rule was changed in commit `40c17ee` to accept jobs completed via polling
and to report `client_dropped` separately.

## Editor integration check (manual)

On 2026-10-19 on the Preview, a 73-second mixed Sinhala/English video produced
10 captions through reservation (HTTP 201), signed upload (HTTP 200), finalize
(HTTP 200, about 11 seconds), and status polling (HTTP 200). The browser
Supabase client was not receiving the `NEXT_PUBLIC` values; that bug was found
and fixed. Alignment by ear and accuracy scoring are not done.

## Known gaps

No Known gap is marked verified or closed by this template. Update the canonical
Known gaps list only after the corresponding owner-run evidence has been
captured and reviewed.

- Cue alignment has not been verified by ear.
- Transcription accuracy has not been scored against a ground-truth transcript;
  this remains Phase 4 work.
- Finalize requests dropped intermittently from the test machine and were
  recovered by polling.

## Owner sign-off

- Evidence recorded by: _owner fill-in_
- Review date: _owner fill-in_
- Step 7 accepted: **PENDING (owner action)**
