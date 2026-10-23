# Phase 2 status audit: Steps 8–15 and §7.9

Updated 2026-10-20 through commit `ef2e968`. This is a source-and-test audit;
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
| 13. Unicode SRT import | **DONE** | `lib/captions/srt.ts` strictly decodes UTF-8 SRT up to 1 MB, preserves Unicode text and joiners, accepts supported index/line-ending/timestamp variants, and returns typed actionable failures. Its normalizer sorts, clamps, trims overlaps, and extends or merges sub-300 ms cues while recording every affected source cue and reason. `components/editor/SrtImportControl.tsx` provides a Unicode-only `.srt` picker and confirmation preview; `EditorClient` applies the confirmed replacement through the reducer's single-step `importSrt` command. `srt.test.ts`, `SrtImportControl.test.tsx`, `commands.test.ts`, `tests/fixtures/srtFixtures.ts`, and `editor-shell.spec.ts` cover byte-preserving Sinhala/ZWJ/ZWNJ/mixed/emoji input, BOM/CRLF, malformed encodings and sizes, normalization, confirm/cancel, one-step undo, and absence of Legacy/FM paths. |
| 14. Worker-generated waveform | **DONE** | `lib/media/waveform.worker.ts` uses a bundled module worker and one Mediabunny audio decode to stream mono samples at a 4 kHz target into bounded min/max buckets, with progress, cancellation and a transferred result buffer. `waveformCache.ts` keys IndexedDB entries by the full source fingerprint v1 plus peaks-format version; `waveformClient.ts` reuses cache hits and cancels source changes. `WaveformCanvas.tsx` draws only the zoomed/scrolled visible bucket range on one token-colored canvas. `waveform.ts` documents and detects 2.5%-amplitude/400 ms silence regions, whose edges flow into timeline snapping. Loading and non-fatal failure states preserve editing. `waveform.test.ts`, `waveformClient.test.ts`, `WaveformCanvas.test.ts`, `timelineInteraction.test.ts`, and `editor-shell.spec.ts` cover fixed peak/silence inputs, fingerprint cache hit/miss, mock-worker protocol/cancel, visible-range drawing, silence snapping, a 240-second performance fixture, real browser worker decode, and light/dark snapshots. |
| 15. Phase 1 and Phase 2 acceptance run | **DONE** | The 2026-10-20 offline matrix is green: typecheck, lint, 470 Vitest tests, 49 non-live development-browser tests, 18 production visual tests, and the enforced CSP gate. Owner live evidence recorded on 2026-10-20 about 10:45 UTC (16:15 local) passed `reservation-live.test.ts` and `tenant-isolation.test.ts`: 2 files, 21 passed, 0 failed, 0 skipped. Owner-reported browser/export checks passed for Auto/2/3/4/5 grouping with undo, 9:16 mostly-Sinhala, 16:9 with music, iPhone `.mov`, and near-four-minute sources; cue alignment was checked by ear at early/middle/late cues. Owner-approved the refreshed editor empty/loaded, timeline and waveform snapshots in both themes. `Test/evidence/phase2_acceptance.md` records the complete matrix. Step 7 owner sign-off remains separately PENDING and is not accepted here. |

All §13 implementation steps are DONE. Step 7 owner sign-off remains PENDING
(owner action) and is not marked accepted by this audit.

## §7.9 Phase 2 acceptance criteria

| # | Acceptance criterion | Status | Evidence and gap |
|---:|---|---|---|
| 1 | Correct every caption timing without typing numeric timestamps | **DONE** | `Timeline.tsx` exposes pointer move/resize handles, keyboard 30/300 ms nudges, split, merge and snapping without requiring numeric entry. `commands.test.ts`, `timelineInteraction.test.ts`, and `Timeline.behavior.test.tsx` cover the command and interaction paths. |
| 2 | Smooth drag, resize, zoom, scroll, and playhead movement on a four-minute fixture | **DONE** | The timeline implements preview-only pointer movement until a single pointer-up commit, zoom-scaled layout, horizontal scrolling, draggable playhead and playback following. Waveform decoding runs in a module worker, while `WaveformCanvas` draws only visible buckets. `Timeline.test.ts` lays out a 240-second/300-cue fixture under its performance bound, `waveform.test.ts` processes 240 seconds of 4 kHz samples within its offline budget, and `editor-shell.spec.ts` exercises the real browser worker/canvas path. |
| 3 | Undo/redo restores exact caption text and timing | **DONE** | `lib/captions/commands.ts` stores immutable document snapshots and preserves stable IDs across undo/redo. `commands.test.ts` proves exact text/timing restoration, stable IDs, transcription replacement as one step, edit coalescing, non-undoable selection/zoom, and the 200-entry cap; `TopBar.test.tsx` proves enabled/disabled history controls. |
| 4 | No edit creates negative, zero-length, out-of-range, or accidental overlapping captions | **DONE** | `validateDocument` centralizes the invariants and every timing command passes through `captionEditorReducer`; invalid move, resize, nudge, split, merge, duplicate, Add and load operations return typed notices without changing the document. `document.test.ts`, `commands.test.ts`, and `timelineInteraction.test.ts` cover negative/out-of-range timing, the 300 ms minimum, collisions and boundary clamps. |
| 5 | Provider, SRT, split, and regroup paths enforce 300 ms; generated/regrouped cues target 600 ms or merge | **DONE** | Provider, project-document, Add, Split and Unicode SRT normalization enforce the 300 ms hard minimum. `lib/captions/regroup.ts` implements explicit Auto/2/3/4/5-word regrouping, 350 ms provider-gap and 1000 ms hard-gap boundaries, 600 ms free-silence extension and neighbor merging without token splits. `regroup.test.ts` proves Sinhala/mixed/ZWJ token preservation, every mode, idempotence, switching, gap and duration rules, validation and 300-cue performance; `commands.test.ts` proves one undo step with exact prior cues and IDs restored. Owner-reported 2026-10-20: all five modes behaved correctly in the browser with undo; no measurements were recorded. |
| 6 | Preview and exported MP4 timing match within one output frame | **DONE** | `lib/renderer/timingParity.test.ts` verifies that preview and export feed `videoElement.currentTime` and `sample.timestamp` into the same `paintFrame` renderer and proves the 2.5-second cue boundary changes within one measured output-frame interval from the real MP4 fixture. `tests/export-proof.spec.ts` independently compares preview and exported caption pixels. |
| 7 | Existing Phase 1 transcription, safe-zone, SRT, and MP4 regressions pass | **DONE** | `tests/transcription-flow.spec.ts` exercises the real Transcribe button through real stereo decode/resample plus mocked reservation, signed upload, finalize and poll. `canvasRenderer.test.ts` asserts safe-zone pixels, `srt.test.ts` and `SrtImportControl.test.tsx` cover Unicode SRT, and `export-proof.spec.ts` verifies MP4 video/audio output and preview/export pixels. All passed in the 2026-10-20 matrix. |
| 8 | Signed-out users cannot open editor/call Gemini; authenticated users are rate/quota limited | **DONE** | `app/editor/page.tsx::requireVerifiedUser`, `withVerifiedUser`, route denied-case tests, and `login-shell.spec.ts` prove the offline auth boundary. Owner live run on 2026-10-20 about 10:45 UTC (16:15 local), with `RUN_LIVE_DB_TESTS=1`, passed `reservation-live.test.ts` and `tenant-isolation.test.ts`: 2 files, 21 passed, 0 failed, 0 skipped. |
| 9 | Atomic quota/active-job reservation precedes signed upload token | **DONE** | `lib/transcription/reservation.ts` requests the signed token only after the reservation RPC succeeds; `reservation.test.ts` and `reservationMigration.test.ts` cover ordering and concurrency offline. The same owner live run passed the reservation/quota/active-job/signed-upload suite: 2 files, 21 passed, 0 failed, 0 skipped. |
| 10 | User A cannot operate on User B's job or audio | **DONE** | Production routes use verified ownership and return non-enumerating denials; route tests and the recorded Step 7 live suite cover executor/status denial. The same owner live run passed reservation, Storage and tenant-isolation denied cases: 2 files, 21 passed, 0 failed, 0 skipped. |
| 11 | Unicode SRT imports losslessly; Legacy/FM import stays hidden | **DONE** | `parseUnicodeSrt` uses fatal UTF-8 decoding and preserves cue text, including Sinhala conjuncts, U+200D/U+200C, mixed English, emoji and multi-line text. `srt.test.ts` compares imported text bytes and `tests/fixtures/srtFixtures.ts` covers BOM/CRLF, UTF-16 rejection, empty/oversize input and timing repairs. `SrtImportControl` exposes only a Unicode `.srt` path; its unit test asserts no Legacy/FM/ASCII conversion UI exists. |
| 12 | Unsupported HEVC/audio codecs are rejected before editing with actionable guidance | **DONE** | `lib/media/sourceProbe.ts::classifySourceProbe` rejects HEVC, audio codecs unsupported by Mediabunny's MP4 output, missing audio, browser video/audio decode failure, and sources over four minutes with safe conversion guidance. `sourceProbe.test.ts` covers each boundary without trusting extension or MIME. `EditorClient` completes this probe before setting the source, while `mediabunnyExporter.ts::assertSourceAudioPreserved` independently prevents a silent or corrupt export if audio copying later fails. |
| 13 | Deployed four-minute executor satisfies p95 ≤ 240 seconds | **DONE** | `Test/evidence/phase2_checkpoint1.md` records the original five-fixture PASS at p95 211.05 s. `Test/evidence/phase2_step7.md` records two consecutive authenticated production-executor passes at p95 27.490 s and 25.895 s, both below 240 s. |
| 14 | Reload recovery, polling, five-minute timeout recovery, and retry without duplicate quota/execution | **DONE** | `client.ts` polls at 2 seconds while visible, backs off through 10 seconds, and continues after a dropped finalize request. The protected latest-project-job route verifies ownership and lets `EditorClient` resume active jobs or load a completed result into an empty document. Fake-timer, visibility, client and route-denial tests pass. The recorded Step 7 live suite covers lease expiry/retry accounting, while the deployed gate records completed-via-poll recovery. |
| 15 | Full shell/timeline/toolbar/transport/inspector/dialog states pass both-theme visual and keyboard review | **DONE** | Shell, real timeline, toolbar action row, transport, inspector, shortcuts dialog and Remove All confirmation have keyboard coverage and light/dark timeline snapshots in `tests/editor-shell.spec.ts`, plus the existing shell and modal suites. Owner-approved 2026-10-20: refreshed editor empty/loaded snapshots in light and dark at desktop and mobile sizes, plus timeline and waveform snapshots. |
| 16 | Non-modal inspector leaves playback/scrubbing/selection/transport usable; dialogs trap and restore focus | **DONE** | `InspectorPanel` remains a non-modal `<aside>` while timeline selection and transport controls remain available; `tests/editor-shell.spec.ts` exercises timeline selection with the inspector open. `ModalDialog` traps/restores focus with unit and Playwright coverage, and the new confirmation/help dialogs reuse it. |
| 17 | Dense cues never overlap; zoom/scroll preserves hit targets and contrast; Remove All confirms and undoes once | **DONE** | `Timeline.test.ts` and `timelineInteraction.test.ts` prove non-overlapping 300-cue layout, collision clamps and silence-edge snapping; zoom/scroll and token-based focus/selection/waveform affordances are implemented; `editor-shell.spec.ts` proves Remove All confirmation and one-step undo. Owner-approved 2026-10-20: refreshed editor, timeline and waveform snapshots in both themes, including desktop and mobile editor states. |

## Implemented code missing a direct test

- Caption text editing and per-row Delete in `EditorClient` have no direct
  component or Playwright behavior tests; their reducer commands are covered.
- Applying a resumed completed result only when the editor document is still
  empty is implemented in `EditorClient`; the resume client and route are
  tested directly, but this final component-level race guard is not.

## Audit conclusion

All 17 Phase 2 acceptance criteria are DONE, including the owner-reported Step
6 live suites, real-video/browser/export checks, cue-alignment listening check,
and visual approvals recorded on 2026-10-20. Phase 2 status is **COMPLETE
pending Step 7 owner sign-off**. Step 7 itself is not marked accepted; its
owner sign-off remains PENDING (owner action) in
`Test/evidence/phase2_step7.md`.

## Phase 3 follow-on status

Phase 3 piece 3.1 is implemented through commit `789873a`. The version-2
caption document stores a complete global Unicode caption style plus partial
per-cue overrides, with version-1 migration, property/whole-cue resets and
one-step reducer history. The bundled Inter 4.001 and Noto Sans Sinhala 2.006
files have hash-verified inventory and SIL OFL notices; `FontFace` loading is
local-only and cached by font ID plus binary hash. The Styles inspector exposes
Styles/Fonts and Global/Selected-cue scopes, and preview/export share cached,
grapheme-safe mixed Sinhala/Latin canvas layout and painting.

Automated model, reducer, font loading/failure, renderer, cache, inspector,
keyboard and light/dark snapshot tests pass. Owner approved the light and dark
Styles inspector snapshots on 2026-10-20.

Phase 3 piece 3.2 is implemented through commit `1cc882a`. Caption document v3
migrates vertical-only v1/v2 placement into normalized X/Y with explicit clamp
and safe-zone snap settings. Preview and export share complete-box placement,
including outline, shadow and background extents. The non-modal Position
inspector provides presets, sliders, live percentages and toggles; the video
preview supports two-axis drag, one commit per drag, and Escape cancellation.
Automated tests cover all three output ratios, warnings, snapping, clamp policy,
keyboard paths and Sinhala/English preview/export placement parity. Owner
approved the light and dark Position inspector snapshots on 2026-10-20. On the
same date, the owner approved the 1:1 safe zone (`left 0.08`, `top 0.10`,
`right 0.92`, `bottom 0.90`) and 16:9 safe zone (`left 0.05`, `top 0.08`,
`right 0.95`, `bottom 0.92`) as proposed.

Phase 3 piece 3.3 is implemented through commit `f91f306`, with its version-4
document model and renderer work in commits `fd15a30` and `22e5818`. The model
stores validated solid active-word text and box settings, migrates older
documents, resets to defaults, and records reducer changes as undoable steps.
Preview and export share cached token- and grapheme-safe highlight layout and
painting. The non-modal Display inspector owns the single Word grouping
control, exposes accessible named swatches plus box controls, and keeps
Gradient visibly disabled until export parity is implemented. The editor also
shows an accessible `Approximate word timing` label for the visible cue.
Automated boundary, Sinhala/mixed wrapping, token integrity, three-time
preview/export parity, performance, migration, undo/reset, keyboard and
snapshot tests pass.

Owner approval is PENDING for the new light/dark Display inspector snapshots
and the refreshed light/dark loaded-editor desktop snapshots. Loaded-editor
mobile baselines were unchanged.

Phase 3 piece 3.4 is implemented through commits `4aae523`, `805b3df`,
`1584944`, and `8161811`. Caption document v5 migrates v1-v4 data and stores validated global
transition settings plus the existing per-cue `transitionOverride`. Reducer
commands provide global/selected scope, reset-to-global, undo, and one history
step per slider pointer interaction. The pure, timestamp-driven progress
function supports None, Soft rise, Fade, Pop/scale, and Slide up from 0.5x to
2x without wall-clock or frame-rate dependence. Its effective entrance is
capped at half of cue duration, leaving a 300 ms cue fully static by 150 ms.

The shared renderer draws the source video before applying a saved transform
only to complete caption graphics, preserving placement and highlight parity;
nested background and active-word box opacity multiply the entrance opacity.
The non-modal Transitions inspector provides five English/Sinhala preview
cards, global/selected scope, duration and speed controls with a labeled 1x
tick, Reset, keyboard operation, and preview-only reduced motion. Automated
tests cover migration, validation, undo/reset, every effect and speed, scrub
determinism, a 300 ms cue, Sinhala and wrapped highlights, three timestamps per
effect for preview/export parity, exporter independence from reduced motion,
keyboard paths, and both-theme snapshots.

Owner approval is PENDING for `caption-transitions-inspector-light-win32.png`
and `caption-transitions-inspector-dark-win32.png`. FM/4u legacy fonts,
templates, presets, gradients, manual word-boundary editing and database
migrations remain outside pieces 3.1-3.4.

Phase 3 piece 3.5 is implemented in application code through commits
`09fb174`, `1392227`, `01aeef8`, and `9d6384a`. Caption document v6 persists
word grouping with a version-safe migration. Six immutable Unicode-only
CaptionDeck templates copy complete style, highlight, position, grouping and
transition configurations into the editable document as one undoable step.
The versioned preset model rejects unknown/newer documents and surfaces
explicit bundled-font fallback notices. Protected routes provide list, create,
duplicate, rename and confirmed delete without exposing foreign presets.

The existing `caption_presets` table hardening migration is
`20261021044251_phase3_caption_presets_hardening.sql`; static checks cover the
trimmed 1-60 name rule, JSON object/numeric version shape, sub-16-KiB document,
serialized 50-row owner cap and trigger-function denial to browser roles. The
owner applied it to the linked database on 2026-10-21 after a dry run showed it
as the sole pending migration; the afterward migration list showed it on both
the local and remote sides. The corrected read-only verification returned 8/8
PASS: table, five constraints, zero invalid rows, maximum owner count 0,
`postgres`/empty-search-path/security-definer function security, one limit
trigger, four owner policies, and RLS enabled. Its first run failed with `42883`
because of `pg_catalog.coalesce`; commit `d3e6b9d` changed it to plain
`coalesce`. At about 05:30 UTC (11:00 local), the opt-in
`caption-presets-live.test.ts` suite passed 3, failed 0, skipped 0, covering
cross-user denial, name/size/version rejection and the 50-preset cap.
Automated renderer parity passes for every template with Sinhala, English and
mixed text at three times. The light/dark Templates, Styles, Fonts and Presets
snapshots and representative bright/dark/skin-tone/product-shelf readability
gallery are captured but PENDING owner approval. Phase 3 remains PARTIAL:
Phase 3.3 Display/loaded-editor snapshots and Phase 3.4 Transitions snapshots
also remain PENDING owner action. The colors remain proposed; no FM/4u, cursive
template, gradient, or manual word-boundary editing was added.

## Phase 3A follow-on status

Phase 3A piece 3A.1 (font inventory and cmap coverage analysis) is **DONE**.
The on-demand Node tool in `scripts/font-inventory/` inventories every TTF below
`Test/Fonts/`, identifies binaries by SHA-256, reads embedded name metadata and
cmap tables, applies explicitly guessed encoding labels, separates exact hash
duplicates, and computes key-level coverage from the mapping source. Its
deterministic parser, duplicate grouping and matrix computation are covered by
`tests/font-inventory.test.ts` using two tiny generated SFNT fixtures.

The generated evidence is `Test/evidence/phase3a_font_inventory.md`; the full
machine-readable result is `data/fonts/legacy-font-inventory.json`. The current
snapshot independently confirms 57 files, 49 distinct hashes, 38 proposed
design-family groups and 29 test-picker entries. FMAbhaya is the sole
production candidate binary (including its exact-hash aliases), FMMalithi is
QA-only, the plan exclusions are recorded with their observed hashes/coverage,
and every other binary remains hidden pending QA. Cmap presence is explicitly
not visual approval. No legacy font was copied to `public/`, exposed in the UI,
or connected to conversion/rendering. Phase 3A overall remains **PARTIAL**:
visual approval, renderer integration, typing/import flows and release gates
belong to later pieces. The complete owner-stated permission record dated
2026-10-03 is retained at
`Test/evidence/font-licensing/2026-10-03-team-permission.md` and covers both the
FM fonts and the 4u fonts pack.

Phase 3A piece 3A.2 (pure conversion core and offline glyph analysis) is
**DONE** for its approved scope through commits `dc364e6` and `bed4ae4`.
`lib/legacyFonts/mappingData.ts` is the single versioned mapping data source;
`lib/legacyFonts/converter.ts` provides deterministic DOM-free `uni2fm` and
`fm2uni` conversion with grapheme-indexed prepared runs and typed unmapped,
missing-cmap-key and unsupported-sequence warnings. NFC normalization is
conversion-only and never mutates caption input. The approved pre-joined table
remains empty. Characterization tests cover all 15 prototype samples,
mapped-set round trips, mixed-script run boundaries, missing/unmapped keys,
joiner behavior and canonical-equivalent graphemes.

The offline `scripts/font-inventory/glyph-sheet.mjs` tool generated the
hash-qualified canonical FMAbhaya sheet at
`Test/evidence/glyph-sheets/FM-Abhaya-84ef1150b4bd.html`, covering 191 printable
ASCII/Latin-1 cmap keys. It is analysis evidence only: no UI, renderer,
document, typing, paste, import or export path imports the converter or glyph
sheet, and no legacy font was added to `public/`.

Phase 3A piece 3A.4a (FMAbhaya keys for ඊ and ඕ) is **DONE**. The owner
confirmed in Microsoft Word on 2026-10-21 that `B` displays ඊ and the exact
sequence `Ts` displays ඕ. The retained reference is
`Test/evidence/phase3a-word-references/FMAbhaya-B-and-Ts.png`. Mapping version 2
adds both independent vowels and removes them from `pendingKeys`; the canonical
FMAbhaya inventory confirms `B`, `T` and `s` are present. Converter tests cover
both letters alone, inside Sinhala words and in mixed text, longest-match
decoding, the documented lossy invalid spelling `ඔ + ි`, unchanged standalone
`T`/`s` behavior, and all previous characterization samples. Golden-frame
comparison against Word references for the full set of ten sentences remains
**PENDING (3A.4b)**.

Phase 3A piece 3A.3 (FMAbhaya shared rendering) is **DONE for automated scope;
owner visual review remains PENDING**. The exact canonical binary is bundled at
`public/fonts/FM-Abhaya.ttf` and verified by
`lib/fonts/fontInventory.test.ts`. `lib/fonts/fontLoader.ts` loads it from a
local hash-keyed inventory entry only when selected. Document version 7 and
preset version 2 add global/per-cue `sinhalaRendering`, with older versions
migrating to Unicode and reducer edits covered by undo tests.

`lib/legacyFonts/rendering.ts` converts Unicode to ephemeral prepared draw runs;
FM key strings do not enter documents or history. The shared
`lib/renderer/canvasRenderer.ts` measures FMAbhaya, Inter and Noto runs, keeps
overlay sequences atomic, preserves Unicode word/grapheme wrapping and drives
both preview and export. Missing mappings/keys use visible per-character Noto
fallback, the Fonts tab reports load/warning state, and export confirmation
names affected characters. Tests cover all 15 prototype samples, mixed text,
cache invalidation, highlights/parity at three times, fallback, migration,
undo, and a 300-cue render path. Refreshed light/dark Fonts inspector snapshots
are **PENDING owner approval**. Phase 3A remains **PARTIAL** because the full
Word-reference comparison (3A.4b), physical-mobile benchmark evidence and new
input-flow visual approvals remain open.

Phase 3A piece 3A.4 (latency benchmark and editor text limit) is **DONE on the
measured local desktop; physical mobile evidence remains PENDING owner action**.
`Test/evidence/phase3a_benchmarks.md` records the raw Chromium samples and gate
results. The corrected limit behavior preserves over-limit transcription and
SRT cues unchanged, flags each affected cue with measured code-point/grapheme
counts, and blocks export until fixed; deliberate text edits and merges remain
rejecting operations. `textLimits.test.ts` and `commands.test.ts` prove these
boundaries.

Phase 3A piece 3A.5 (legacy typing, paste and SRT input) is **DONE for automated
scope; visual approval remains PENDING** through feature commit `0cdee5d`.
`lib/legacyFonts/input.ts`, `LegacyCaptionInput.tsx`,
`LegacyInputModeControl.tsx` and `SrtImportControl.tsx` implement explicit
FMAbhaya typing, transient longest-match preview, reversible per-word paste
classification, exact clipboard-family alias handling and explicit Unicode or
Legacy/FM SRT preview. Only Unicode is committed to caption documents, history
and serialized SRT. Automated proof and the four pending light/dark baselines
are listed in `Test/evidence/phase3a_input.md`.
