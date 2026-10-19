# Phase 2 status audit: Steps 8–15 and §7.9

Updated 2026-10-19 through commit `fc1764f`. This is a source-and-test audit;
no live tests were run. A test file that is opt-in or whose result is still
recorded as pending is evidence of coverage intent, not evidence of a passing
owner run.

Status meanings:

- **DONE** — the planned behavior exists and the repository contains passing
  evidence for the relevant acceptance boundary.
- **PARTIAL** — some production behavior or tests exist, but the complete step
  or acceptance boundary is not implemented or not yet verified.
- **NOT STARTED** — no production implementation of the planned capability was
  found. A visual placeholder or disabled control does not count as an
  implementation.

## §13 implementation sequence: Steps 8–15

| Step | Status | Evidence and gap |
|---:|---|---|
| 8. Local-source compatibility gate | **DONE** | `lib/media/sourceProbe.ts` uses Mediabunny metadata and browser decode checks to inspect the real container, video/audio codecs, display dimensions, rotation, and duration before `EditorClient` accepts a file; `sourceProbe.test.ts` covers MP4/H.264/AAC, HEVC MOV, incompatible audio, absent audio, decode failure, and duration rejection. `lib/media/sourceFingerprint.ts` computes fingerprint v1 from metadata plus labeled first/middle/last 1 MiB samples (or one read for a smaller file), covered by `sourceFingerprint.test.ts`; `EditorClient` retains it only in editor state. `lib/transcription/audioLimits.ts` and `client.test.ts` enforce the migration/configured 16 MiB extracted-WAV ceiling before reservation. `lib/media/sourceHandleStore.ts` provides project-keyed IndexedDB handle recovery with permission/missing/moved-file fallbacks and removal, covered by `sourceHandleStore.test.ts`. `lib/export/mediabunnyExporter.ts::assertSourceAudioPreserved` fails closed rather than emitting a silent export, covered by `mediabunnyExporter.test.ts`. |
| 9. Versioned caption-cue document | **DONE** | `lib/captions/document.ts` defines the version-1 `ProjectDocument`, millisecond `CaptionCue`, stable cue/word IDs, `TimedWord.timingSource`, global style, position, safe-zone, selection, zoom, derived approximate-timing state, typed non-throwing validation, transcription conversion, approximate-word recalculation, and the unchanged `{s,e,t}` renderer adapter. `lib/captions/document.test.ts` proves sentence-level conversion without regrouping, adapter round-trip, stable IDs, every timing/containment/overlap invariant, and preservation of manually adjusted word timing. `EditorClient` now renders and exports through `toRenderCaptions`. |
| 10. Reducer/commands with undo and redo | **DONE** | `lib/captions/commands.ts::captionEditorReducer` provides the approved load, text, add, delete, remove-all, style, position, safe-zone, selection, undo, and redo commands with typed rejection notices, a 200-snapshot cap, one-second same-cue text coalescing, non-undoable selection/zoom, and collision-free gap placement. `components/editor/EditorClient.tsx` routes its existing edits and transcription results through the reducer, wires TopBar state, and handles Ctrl/Cmd+Z, Ctrl+Shift+Z, and Ctrl+Y without intercepting text-field undo. `commands.test.ts` and `TopBar.test.tsx` prove history restoration, ID stability, coalescing, rejection, gap cases, history cap, shortcuts, and enabled states. |
| 11. Timeline and editor interaction shell | **DONE** | `components/editor/Timeline.tsx` renders an adaptive ruler, draggable copper playhead, zoom controls, token-styled horizontal scrolling, true millisecond-positioned cue blocks, selection and approximate-timing affordances, roving keyboard focus, and playback-following auto-scroll that yields after manual scrolling. `EditorClient` synchronizes timeline, list, preview time and transport; `Transport` Previous/Next and global Space playback are wired. `Timeline.test.ts`, `Timeline.behavior.test.tsx`, and `tests/editor-shell.spec.ts` cover layout, a 240-second/300-cue performance fixture, selection, auto-scroll yielding, keyboard operation, transport synchronization, and light/dark timeline snapshots. |
| 12. Cue timing/edit commands | **DONE** | `lib/captions/commands.ts` routes move, resize, 30/300 ms nudge, split, merge-next and duplicate through the invariant-checked reducer as one undo step; approximate word intervals are recalculated while manual timings are preserved. `lib/captions/snapping.ts` provides zoom-derived snapping to the playhead, neighbors and video bounds with a waveform/silence extension point. `Timeline.tsx` provides body/edge pointer editing with preview-before-commit, Escape cancellation, visible clamp/snap boundaries, shortcuts and working action controls. `EditorClient` keeps selection/playhead synchronized and confirms Remove All through `ModalDialog`. `commands.test.ts`, `snapping.test.ts`, `timelineInteraction.test.ts`, `Timeline.behavior.test.tsx`, and `editor-shell.spec.ts` cover command rejection, collision/minimum-duration clamps, one commit per drag, cancellation, shortcuts, dense cues, and one-step Remove All undo. |
| 13. Unicode SRT import | **NOT STARTED** | No production SRT parser, validation/normalization, preview, import control, or undo integration was found under `app/`, `components/`, or `lib/`. No Phase 2 Unicode SRT tests or fixtures were found. Legacy/FM UI is also not exposed, which is correct but does not implement Unicode import. |
| 14. Worker-generated waveform | **NOT STARTED** | No waveform peak generator, Web Worker, fingerprint-keyed peak cache, waveform canvas, silence-region analysis, or waveform test was found. Browser audio decoding currently exists only for transcription extraction in `lib/transcription/client.ts`. |
| 15. Phase 1 and Phase 2 acceptance run | **PARTIAL** | Existing coverage includes shell/theme/accessibility visuals (`tests/visual-shell.spec.ts`, `tests/editor-shell.spec.ts`, `tests/login-shell.spec.ts`), modal focus, CSP, MP4 export (`tests/export-proof.spec.ts`), tenant isolation, reservation races, executor lifecycle, cleanup/Cron, and the deployed p95 evidence in `Test/evidence/phase2_checkpoint1.md` and `phase2_step7.md`. The Step 7 migration/live-suite fields remain `PENDING (owner action)`, and there are no timeline, undo/redo, Unicode SRT, fingerprint/file-handle, waveform, dense-cue, or cue-boundary acceptance suites. |

The first §13 step that is not fully done is **Step 13**.

## §7.9 Phase 2 acceptance criteria

| # | Acceptance criterion | Status | Evidence and gap |
|---:|---|---|---|
| 1 | Correct every caption timing without typing numeric timestamps | **DONE** | `Timeline.tsx` exposes pointer move/resize handles, keyboard 30/300 ms nudges, split, merge and snapping without requiring numeric entry. `commands.test.ts`, `timelineInteraction.test.ts`, and `Timeline.behavior.test.tsx` cover the command and interaction paths. |
| 2 | Smooth drag, resize, zoom, scroll, and playhead movement on a four-minute fixture | **DONE** | The timeline implements preview-only pointer movement until a single pointer-up commit, zoom-scaled layout, horizontal scrolling, draggable playhead and playback following. `Timeline.test.ts` lays out a 240-second/300-cue fixture under its performance bound, while `timelineInteraction.test.ts` exercises dense-fixture clamping and `editor-shell.spec.ts` exercises the browser interaction surface. |
| 3 | Undo/redo restores exact caption text and timing | **DONE** | `lib/captions/commands.ts` stores immutable document snapshots and preserves stable IDs across undo/redo. `commands.test.ts` proves exact text/timing restoration, stable IDs, transcription replacement as one step, edit coalescing, non-undoable selection/zoom, and the 200-entry cap; `TopBar.test.tsx` proves enabled/disabled history controls. |
| 4 | No edit creates negative, zero-length, out-of-range, or accidental overlapping captions | **DONE** | `validateDocument` centralizes the invariants and every timing command passes through `captionEditorReducer`; invalid move, resize, nudge, split, merge, duplicate, Add and load operations return typed notices without changing the document. `document.test.ts`, `commands.test.ts`, and `timelineInteraction.test.ts` cover negative/out-of-range timing, the 300 ms minimum, collisions and boundary clamps. |
| 5 | Provider, SRT, split, and regroup paths enforce 300 ms; generated/regrouped cues target 600 ms or merge | **PARTIAL** | Provider, project-document, Add and Split paths enforce the 300 ms hard minimum, and Merge is implemented; `captionResult.test.ts`, `document.test.ts`, and `commands.test.ts` prove those paths. Unicode SRT and later regrouping with its 600 ms target remain unimplemented. |
| 6 | Preview and exported MP4 timing match within one output frame | **PARTIAL** | `VideoStage.tsx` and `lib/export/mediabunnyExporter.ts` both call `paintFrame`, and `tests/export-proof.spec.ts` checks preview/export caption pixels and output media. It does not compare cue boundary timing to within one output frame. |
| 7 | Existing Phase 1 transcription, safe-zone, SRT, and MP4 regressions pass | **PARTIAL** | Production transcription has unit/gate evidence; safe-zone rendering remains in `VideoStage`/`paintSafeZone`; MP4 export is covered by `tests/export-proof.spec.ts`. SRT capability and regression coverage are absent, and safe-zone rendering has no dedicated regression assertion. |
| 8 | Signed-out users cannot open editor/call Gemini; authenticated users are rate/quota limited | **PARTIAL** | `app/editor/page.tsx::requireVerifiedUser`, `withVerifiedUser`, route denied-case tests, `tests/login-shell.spec.ts`, and `tests/auth-live.spec.ts` cover the auth boundary. Reservation rate/quota enforcement exists in the Step 6 migration and `tests/reservation-live.test.ts`, but the canonical evidence still records its owner live verification as pending. |
| 9 | Atomic quota/active-job reservation precedes signed upload token | **PARTIAL** | `lib/transcription/reservation.ts` requests the signed token only after the reservation RPC succeeds; `reservation.test.ts`, `reservationMigration.test.ts`, and `reservation-live.test.ts` cover ordering/concurrency. The owner-run Step 6 live verification remains pending in `phase2_checkpoint1.md`. |
| 10 | User A cannot operate on User B's job or audio | **PARTIAL** | Ownership checks and non-enumerating denials exist in reservation/finalize/status code. `tests/tenant-isolation.test.ts`, `reservation-live.test.ts`, `transcription-executor-live.test.ts`, and finalize route tests contain cross-user denied cases. Step 7's opt-in live-suite result remains pending in `phase2_step7.md`. |
| 11 | Unicode SRT imports losslessly; Legacy/FM import stays hidden | **NOT STARTED** | No Unicode SRT importer or fixtures exist. Legacy/FM import is not exposed, as required, but the positive Unicode requirement is missing. |
| 12 | Unsupported HEVC/audio codecs are rejected before editing with actionable guidance | **DONE** | `lib/media/sourceProbe.ts::classifySourceProbe` rejects HEVC, audio codecs unsupported by Mediabunny's MP4 output, missing audio, browser video/audio decode failure, and sources over four minutes with safe conversion guidance. `sourceProbe.test.ts` covers each boundary without trusting extension or MIME. `EditorClient` completes this probe before setting the source, while `mediabunnyExporter.ts::assertSourceAudioPreserved` independently prevents a silent or corrupt export if audio copying later fails. |
| 13 | Deployed four-minute executor satisfies p95 ≤ 240 seconds | **DONE** | `Test/evidence/phase2_checkpoint1.md` records the original five-fixture PASS at p95 211.05 s. `Test/evidence/phase2_step7.md` records two consecutive authenticated production-executor passes at p95 27.490 s and 25.895 s, both below 240 s. |
| 14 | Reload recovery, polling, five-minute timeout recovery, and retry without duplicate quota/execution | **PARTIAL** | `lib/transcription/client.ts` starts finalize and polling concurrently and continues after a dropped finalize request; `client.test.ts` covers that path. Step 7 SQL and live-suite tests cover lease expiry and retry accounting, and the deployed gate records completed-via-poll recovery. The client uses a fixed 3-second poll, has no visible/hidden backoff to 10 seconds, and does not discover/resume the latest processing job when a project is reopened. Step 7 live-suite evidence is pending. |
| 15 | Full shell/timeline/toolbar/transport/inspector/dialog states pass both-theme visual and keyboard review | **PARTIAL** | Shell, real timeline, toolbar action row, transport, inspector, shortcuts dialog and Remove All confirmation have keyboard coverage and light/dark timeline snapshots in `tests/editor-shell.spec.ts`, plus the existing shell and modal suites. The new Step 11/12 snapshots still require owner visual approval, so the review boundary remains partial. |
| 16 | Non-modal inspector leaves playback/scrubbing/selection/transport usable; dialogs trap and restore focus | **DONE** | `InspectorPanel` remains a non-modal `<aside>` while timeline selection and transport controls remain available; `tests/editor-shell.spec.ts` exercises timeline selection with the inspector open. `ModalDialog` traps/restores focus with unit and Playwright coverage, and the new confirmation/help dialogs reuse it. |
| 17 | Dense cues never overlap; zoom/scroll preserves hit targets and contrast; Remove All confirms and undoes once | **PARTIAL** | `Timeline.test.ts` and `timelineInteraction.test.ts` prove non-overlapping 300-cue layout and collision clamps; zoom/scroll and token-based focus/selection affordances are implemented; `editor-shell.spec.ts` proves Remove All confirmation and one-step undo. The light/dark snapshots exist, but owner visual/contrast approval of the new interaction states is still pending. |

## Implemented code missing a direct test

- `lib/transcription/client.ts::extractPcmWav` has no test using a real media
  fixture to verify Mediabunny decode, channel mixing, resampling, and emitted
  WAV bytes. Client tests inject a mocked `extractAudio` function.
- `EditorClient`'s real Transcribe button is not exercised end-to-end in a
  browser test through reserve, signed upload, finalize, and polling. The
  repository has mocked-fetch client tests and owner-supplied manual evidence.
- Caption text editing and per-row Delete in `EditorClient` have no direct
  component or Playwright behavior tests; their reducer commands are covered.
- `VideoStage`'s pointer-driven vertical caption positioning and the Position
  range control have no direct interaction test.
- `paintSafeZone` has no dedicated visual or pixel assertion.

## Audit conclusion

Phase 2 is not complete. Authentication, reservation, executor lifecycle,
polling during an active request, cleanup, and deployed executor latency are
substantially implemented. Step 8's local-source gate is implemented and
covered offline. The caption document, history, real timeline and invariant-safe
timing commands are now implemented through Step 12. The remaining sequence
begins at Step 13's Unicode SRT import, followed by waveform work and the
complete acceptance run.
