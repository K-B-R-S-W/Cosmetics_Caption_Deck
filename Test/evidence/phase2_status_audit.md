# Phase 2 status audit: Steps 8–15 and §7.9

Updated 2026-10-19 through commit `8af3466`. This is a source-and-test audit;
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
| 11. Timeline and editor interaction shell | **PARTIAL** | `EditorClient` renders a toolbar shell and cue-chip placeholder; `Transport.tsx` implements play/pause and scrubbing; `InspectorPanel.tsx` is non-modal; `ModalDialog.tsx` has focus containment/restoration, covered by `components/ui/ModalDialog.test.tsx` and `tests/modal-dialog.spec.ts`. `Tabs` keyboard behavior is covered by `components/ui/Tabs.test.tsx` and `tests/editor-shell.spec.ts`. The timeline is explicitly marked as a placeholder and lacks a ruler, copper playhead, selected cue, duration-positioned/non-overlapping chips, zoom, styled horizontal scrolling, action row, and working previous/next cue handlers. `tests/editor-shell.spec.ts` explicitly asserts the placeholder has no editing controls. |
| 12. Cue timing/edit commands | **PARTIAL** | `EditorClient` supports basic caption text edits, Add Caption, and per-row delete through direct state updates. Cue move/resize, collision prevention, snapping, nudging, split, merge, duplicate, selection synchronization, Remove All confirmation, and one-command undo are absent. No tests cover the existing Add Caption or per-row delete behavior. |
| 13. Unicode SRT import | **NOT STARTED** | No production SRT parser, validation/normalization, preview, import control, or undo integration was found under `app/`, `components/`, or `lib/`. No Phase 2 Unicode SRT tests or fixtures were found. Legacy/FM UI is also not exposed, which is correct but does not implement Unicode import. |
| 14. Worker-generated waveform | **NOT STARTED** | No waveform peak generator, Web Worker, fingerprint-keyed peak cache, waveform canvas, silence-region analysis, or waveform test was found. Browser audio decoding currently exists only for transcription extraction in `lib/transcription/client.ts`. |
| 15. Phase 1 and Phase 2 acceptance run | **PARTIAL** | Existing coverage includes shell/theme/accessibility visuals (`tests/visual-shell.spec.ts`, `tests/editor-shell.spec.ts`, `tests/login-shell.spec.ts`), modal focus, CSP, MP4 export (`tests/export-proof.spec.ts`), tenant isolation, reservation races, executor lifecycle, cleanup/Cron, and the deployed p95 evidence in `Test/evidence/phase2_checkpoint1.md` and `phase2_step7.md`. The Step 7 migration/live-suite fields remain `PENDING (owner action)`, and there are no timeline, undo/redo, Unicode SRT, fingerprint/file-handle, waveform, dense-cue, or cue-boundary acceptance suites. |

The first §13 step that is not fully done is **Step 11**.

## §7.9 Phase 2 acceptance criteria

| # | Acceptance criterion | Status | Evidence and gap |
|---:|---|---|---|
| 1 | Correct every caption timing without typing numeric timestamps | **NOT STARTED** | The inspector only displays timing text in `EditorClient`; there are no drag handles, timing controls, nudges, or timing commands. |
| 2 | Smooth drag, resize, zoom, scroll, and playhead movement on a four-minute fixture | **NOT STARTED** | Those timeline interactions do not exist. No four-minute timeline responsiveness test exists. |
| 3 | Undo/redo restores exact caption text and timing | **DONE** | `lib/captions/commands.ts` stores immutable document snapshots and preserves stable IDs across undo/redo. `commands.test.ts` proves exact text/timing restoration, stable IDs, transcription replacement as one step, edit coalescing, non-undoable selection/zoom, and the 200-entry cap; `TopBar.test.tsx` proves enabled/disabled history controls. |
| 4 | No edit creates negative, zero-length, out-of-range, or accidental overlapping captions | **PARTIAL** | `lib/captions/document.ts::validateDocument` now centralizes negative, non-positive, sub-300 ms, past-duration, word-containment, duplicate-ID, and overlap checks. `captionEditorReducer` rejects invalid loads without changing the document, and its Add command selects a free in-duration gap or reports `NO_AVAILABLE_GAP`; `document.test.ts` and `commands.test.ts` cover these cases. Step 12 move/resize/split/merge commands do not exist yet, so their invariant enforcement remains unproven. |
| 5 | Provider, SRT, split, and regroup paths enforce 300 ms; generated/regrouped cues target 600 ms or merge | **PARTIAL** | Provider validation and the new project-document validator both enforce the 300 ms hard minimum, while Add Caption uses a 2-second target and refuses gaps below 300 ms; `captionResult.test.ts`, `document.test.ts`, and `commands.test.ts` prove those paths. Unicode SRT, split, regrouping, the 600 ms regrouping target, and neighbor merging remain Steps 12–13 and are intentionally not implemented here. |
| 6 | Preview and exported MP4 timing match within one output frame | **PARTIAL** | `VideoStage.tsx` and `lib/export/mediabunnyExporter.ts` both call `paintFrame`, and `tests/export-proof.spec.ts` checks preview/export caption pixels and output media. It does not compare cue boundary timing to within one output frame. |
| 7 | Existing Phase 1 transcription, safe-zone, SRT, and MP4 regressions pass | **PARTIAL** | Production transcription has unit/gate evidence; safe-zone rendering remains in `VideoStage`/`paintSafeZone`; MP4 export is covered by `tests/export-proof.spec.ts`. SRT capability and regression coverage are absent, and safe-zone rendering has no dedicated regression assertion. |
| 8 | Signed-out users cannot open editor/call Gemini; authenticated users are rate/quota limited | **PARTIAL** | `app/editor/page.tsx::requireVerifiedUser`, `withVerifiedUser`, route denied-case tests, `tests/login-shell.spec.ts`, and `tests/auth-live.spec.ts` cover the auth boundary. Reservation rate/quota enforcement exists in the Step 6 migration and `tests/reservation-live.test.ts`, but the canonical evidence still records its owner live verification as pending. |
| 9 | Atomic quota/active-job reservation precedes signed upload token | **PARTIAL** | `lib/transcription/reservation.ts` requests the signed token only after the reservation RPC succeeds; `reservation.test.ts`, `reservationMigration.test.ts`, and `reservation-live.test.ts` cover ordering/concurrency. The owner-run Step 6 live verification remains pending in `phase2_checkpoint1.md`. |
| 10 | User A cannot operate on User B's job or audio | **PARTIAL** | Ownership checks and non-enumerating denials exist in reservation/finalize/status code. `tests/tenant-isolation.test.ts`, `reservation-live.test.ts`, `transcription-executor-live.test.ts`, and finalize route tests contain cross-user denied cases. Step 7's opt-in live-suite result remains pending in `phase2_step7.md`. |
| 11 | Unicode SRT imports losslessly; Legacy/FM import stays hidden | **NOT STARTED** | No Unicode SRT importer or fixtures exist. Legacy/FM import is not exposed, as required, but the positive Unicode requirement is missing. |
| 12 | Unsupported HEVC/audio codecs are rejected before editing with actionable guidance | **DONE** | `lib/media/sourceProbe.ts::classifySourceProbe` rejects HEVC, audio codecs unsupported by Mediabunny's MP4 output, missing audio, browser video/audio decode failure, and sources over four minutes with safe conversion guidance. `sourceProbe.test.ts` covers each boundary without trusting extension or MIME. `EditorClient` completes this probe before setting the source, while `mediabunnyExporter.ts::assertSourceAudioPreserved` independently prevents a silent or corrupt export if audio copying later fails. |
| 13 | Deployed four-minute executor satisfies p95 ≤ 240 seconds | **DONE** | `Test/evidence/phase2_checkpoint1.md` records the original five-fixture PASS at p95 211.05 s. `Test/evidence/phase2_step7.md` records two consecutive authenticated production-executor passes at p95 27.490 s and 25.895 s, both below 240 s. |
| 14 | Reload recovery, polling, five-minute timeout recovery, and retry without duplicate quota/execution | **PARTIAL** | `lib/transcription/client.ts` starts finalize and polling concurrently and continues after a dropped finalize request; `client.test.ts` covers that path. Step 7 SQL and live-suite tests cover lease expiry and retry accounting, and the deployed gate records completed-via-poll recovery. The client uses a fixed 3-second poll, has no visible/hidden backoff to 10 seconds, and does not discover/resume the latest processing job when a project is reopened. Step 7 live-suite evidence is pending. |
| 15 | Full shell/timeline/toolbar/transport/inspector/dialog states pass both-theme visual and keyboard review | **PARTIAL** | Shell, login, editor empty/loaded states, transport clips, tabs, modal behavior, and dark/light snapshots exist in `tests/visual-shell.spec.ts`, `editor-states-visual.spec.ts`, `editor-shell.spec.ts`, and `modal-dialog.spec.ts`. The real timeline, selected cue, action row, destructive confirmations, and their visual/keyboard states do not exist. |
| 16 | Non-modal inspector leaves playback/scrubbing/selection/transport usable; dialogs trap and restore focus | **PARTIAL** | `InspectorPanel` is an `<aside>` rather than a dialog; `ModalDialog` traps/restores focus and has unit/Playwright coverage. Scrubbing and transport remain rendered beside the inspector, but there is no timeline/cue selection to exercise and no test that operates playback, scrubbing, and future timeline selection while the inspector is open. |
| 17 | Dense cues never overlap; zoom/scroll preserves hit targets and contrast; Remove All confirms and undoes once | **NOT STARTED** | Timeline chips are placeholder flow-layout elements rather than temporal blocks. Zoom/scroll, dense-cue collision handling, Remove All confirmation, and single-command undo are absent, with no corresponding tests. |

## Implemented code missing a direct test

- `lib/transcription/client.ts::extractPcmWav` has no test using a real media
  fixture to verify Mediabunny decode, channel mixing, resampling, and emitted
  WAV bytes. Client tests inject a mocked `extractAudio` function.
- `EditorClient`'s real Transcribe button is not exercised end-to-end in a
  browser test through reserve, signed upload, finalize, and polling. The
  repository has mocked-fetch client tests and owner-supplied manual evidence.
- Add Caption, caption text editing, and per-row Delete in `EditorClient` have
  no direct component or Playwright behavior tests.
- `VideoStage`'s pointer-driven vertical caption positioning and the Position
  range control have no direct interaction test.
- `paintSafeZone` has no dedicated visual or pixel assertion.
- Previous/Next caption controls become enabled after media loads but
  `EditorClient` supplies no handlers; existing tests cover only the disabled
  empty-editor scrubber/transport state.

## Audit conclusion

Phase 2 is not complete. Authentication, reservation, executor lifecycle,
polling during an active request, cleanup, and deployed executor latency are
substantially implemented. Step 8's local-source gate is implemented and
covered offline. The remaining sequence begins at Step 9's caption document
and history foundation required before the real timeline,
editing commands, Unicode SRT import, waveform, and complete acceptance suite
can be delivered.
