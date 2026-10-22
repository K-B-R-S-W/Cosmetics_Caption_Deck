# Phase 2 acceptance matrix

Recorded 2026-10-20. This file separates passing repository evidence from
owner actions and later-phase work. No live test was run during Step 15.

**Phase 2 status: COMPLETE pending Step 7 owner sign-off.** All 17 acceptance
criteria below are DONE. This status does not mark Step 7 accepted; its owner
sign-off remains PENDING (owner action).

## Automated matrix run

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS, 470 passed and 50 opt-in/live tests skipped.
- `npx playwright test --workers=1`: PASS, 49 passed and 2 opt-in live tests
  skipped. The serial run avoids local CPU contention between browser export
  and the shared development auth stub.
- `npm run test:visual`: PASS, 18 production-build snapshots.
- `npm run test:csp`: PASS, one enforced-production test with zero reported
  CSP violations.

The eight refreshed production editor baselines cover empty and loaded editor
states in light/dark at 1440x900 and 390x844. The light timeline and waveform
clip baselines were also refreshed to remove the Next.js development badge.

## §7.9 criteria

| # | Status | Passing evidence or remaining boundary |
|---:|---|---|
| 1 | **DONE** | Timing move/resize/nudge/split/merge tests in `commands.test.ts`, `timelineInteraction.test.ts`, and `Timeline.behavior.test.tsx`. |
| 2 | **DONE** | 240-second/300-cue timeline and waveform performance tests plus browser timeline interaction coverage. |
| 3 | **DONE** | Exact text/timing undo-redo, stable-ID and history-cap tests in `commands.test.ts`. |
| 4 | **DONE** | Document invariants and rejected-command tests prevent negative, short, out-of-range and overlapping edits. |
| 5 | **DONE** | Provider, SRT, Add, Split and regrouping enforce the 300 ms hard minimum. `regroup.test.ts` proves Auto/2/3/4/5 modes, the 600 ms extension-or-neighbor-merge target, hard silent-gap boundaries, invariant validation, Unicode token preservation and 300-cue performance; `commands.test.ts` proves one-step undo and exact cue/ID restoration. Owner-reported 2026-10-20: Auto/2/3/4/5 behaved correctly in the browser with undo; no measurements were recorded. |
| 6 | **DONE** | `timingParity.test.ts` proves the shared preview/export renderer changes at the cue boundary within one measured fixture frame; `export-proof.spec.ts` compares output pixels. |
| 7 | **DONE** | Real-fixture transcription extraction, safe-zone pixels, Unicode SRT and MP4 regressions passed. |
| 8 | **DONE** | Signed-out denial passes offline. Owner live run on 2026-10-20 about 10:45 UTC (16:15 local), with `RUN_LIVE_DB_TESTS=1`: `tests/reservation-live.test.ts` and `tests/tenant-isolation.test.ts`, 2 files, 21 tests passed, 0 failed, 0 skipped, covering the authenticated rate/quota boundary. |
| 9 | **DONE** | Atomic ordering and races pass offline/static tests. The same owner live run passed the reservation, quota, active-job and signed-upload cases: 2 files, 21 passed, 0 failed, 0 skipped. |
| 10 | **DONE** | Route and Step 7 executor ownership denials pass. The same owner live run passed reservation, Storage and tenant-isolation denied cases: 2 files, 21 passed, 0 failed, 0 skipped. |
| 11 | **DONE** | Unicode Sinhala/ZWJ/ZWNJ/mixed/emoji SRT byte-preservation and hidden Legacy/FM paths pass. |
| 12 | **DONE** | Container/codec/decode classifications and fail-closed source-audio export tests pass. |
| 13 | **DONE** | Owner-recorded deployed gates pass at p95 211.05 seconds and, for the authenticated executor, 27.490/25.895 seconds. |
| 14 | **DONE** | Adaptive polling, hidden-tab backoff, latest-job reopen recovery, lease recovery/retry live evidence, and completed-via-poll gate evidence are recorded. |
| 15 | **DONE** | Automated keyboard and both-theme snapshots pass. Owner-approved 2026-10-20: refreshed editor empty/loaded snapshots in light and dark at desktop and mobile sizes, plus the timeline and waveform snapshots. |
| 16 | **DONE** | Inspector interaction and modal focus containment/restoration pass unit and browser tests. |
| 17 | **DONE** | Dense cues, hit targets, snapping and Remove All pass. Owner-approved 2026-10-20: refreshed editor, timeline and waveform snapshots in both themes, including desktop and mobile editor states. |

## Owner evidence recorded on 2026-10-20

- Owner-reported, no measurements recorded: Auto/2/3/4/5 word-grouping modes
  behaved correctly in the browser with undo.
- Owner-reported, no measurements recorded: Preview and MP4 export passed for
  a 9:16 mostly-Sinhala phone video, a 16:9 video with music, an iPhone `.mov`,
  and a near-four-minute video.
- Owner-reported, no measurements recorded: cue alignment was verified by ear
  at an early, middle and late cue.
- Owner-approved: refreshed editor empty/loaded snapshots in light, dark,
  desktop and mobile, plus timeline and waveform snapshots.

## Owner action still required

- Step 7 owner sign-off remains PENDING (owner action). This acceptance summary
  does not mark Step 7 accepted.

## Phase 2 implementation status

- Auto/2/3/4/5-word regrouping and its 600 ms target/neighbor-merge behavior
  are implemented and covered by offline tests. No implementation gap remains
  in the scoped Phase 2 acceptance matrix. All 17 criteria are DONE; overall
  completion remains pending the separate Step 7 owner sign-off.

## Intentionally deferred beyond Phase 2

- Phase 3: full style/effect/transition/highlight and advanced positioning
  acceptance.
- Phase 3A: Legacy/FM typing, paste, SRT conversion, font catalog and glyph
  coverage approval.
- Phase 4: transcription accuracy, cue-boundary scoring against human truth,
  glossary accuracy and cost validation.
- Phase 5: dashboard, autosave/concurrency, recovery UI, retained projects and
  cleanup-operator alert consumption.
- Phase 6: production deployment acceptance and any worker/managed-rendering
  fallback required by real-device export limits.
