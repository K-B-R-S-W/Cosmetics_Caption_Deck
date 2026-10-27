# Phase 3 status

Phase 5 Stage A foundations: [phase5_stageA.md](phase5_stageA.md) (2026-10-27; Part 2 implemented offline, migration and live acceptance NOT RUN).

Phase 4 is **CLOSED by owner decision** (owner-reported), with open items: accuracy gate not scored; alternatives and confidence not built; Step 1 partial; Step 4 not run (owner-deferred until all phases are complete, mandatory before production release); server-side bypass checks not run; Step 7 provenance/timing accuracy not evidenced. See [phase4_stageA.md](phase4_stageA.md) for the closeout and exceptions. Stage B is not defined in the repository.

Updated 2026-10-25 for the Phase 3.6 additions. Pieces 3.1-3.5 remain **COMPLETE**. Phase 3.6 Stages 1, 2A-2D and 2F are **DONE** with owner-approved snapshots. Stage 2E-2 retains 113 enabled legacy binaries after the owner's seven-font rejection decision, with per-font owner review and refreshed Fonts snapshots still pending. Stage 2G is implemented and locally verified, with its light/dark export-dialog snapshots pending owner approval. Stages 3A and 3B are implemented and locally verified, and their refreshed Transitions snapshots were owner-approved on 2026-10-25. Stage 3C is implemented and locally verified, with its refreshed Transitions snapshots pending owner approval. Stage 4a-1 and 4a-2 are implemented and locally verified, with refreshed Display/Templates/Presets snapshots APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo). Stages 4b-1a, 4b-1b and 4b-2 are implemented and locally verified; their refreshed timing snapshots are APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo).

Stage 3A transition expansion is implemented and locally verified; the two refreshed Transitions inspector snapshots were owner-approved on 2026-10-25. See `Test/evidence/transitions_3a.md`.

Stage 3B blur-in and deterministic glitch transitions are implemented and locally verified; the two refreshed Transitions inspector snapshots were owner-approved on 2026-10-25. See `Test/evidence/transitions_3b.md`.

Stage 3C typewriter, word-by-word, and CaptionDeck-defined compact-emphasis transitions are implemented and locally verified; refreshed light/dark Transitions inspector snapshots await owner approval. See `Test/evidence/transitions_3c.md`.

Stage 4a-1 global voice color sweep is implemented and locally verified; document v14 and preset v5 preserve prior active-word behavior, and sweep uses the shared preview/export renderer. Refreshed active-word and sweep Display snapshots are APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo). See `Test/evidence/sweep_4a1.md`.

Stage 4a-2 per-cue highlight and sweep overrides are implemented and locally verified; document v15 resolves complete cue overrides through the unchanged shared renderer, and the Display inspector now supports Global/Selected cue scope. Refreshed Display, Templates, and Presets snapshots are APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo). See `Test/evidence/sweep_4a2.md`.

Stage 4b-1a precise single-caption timing, reset-to-original, and the preview-first long-caption helper are implemented and locally verified; refreshed light/dark timeline snapshots are APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo). See `Test/evidence/timing_4b1a.md`.

Stage 4b-1b contiguous range selection, shift, affine stretch/compress, reset-to-original, one-step undo/redo, and renderer-only live preview are implemented and locally verified; refreshed light/dark range and timeline snapshots are APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo). See `Test/evidence/timing_4b1b.md`.

Stage 4b-2 global and per-caption render-time word timing offset/speed, version 17 migration, shared preview/export mapping, collapse warnings, undo/redo and coalesced controls are implemented and locally verified; new light/dark Word timing snapshots are APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo). See `Test/evidence/word_timing_4b2.md`.

Stage 2H update: the owner approved all 113 retained legacy fonts on 2026-10-25; this supersedes the historical `owner-pending` / `Needs review` references, while the refreshed Fonts snapshots remain pending. See `Test/evidence/phase3_6_legacy_font_qa.md`.

| Piece | Status | Evidence and remaining boundary |
|---|---|---|
| 3.1 Unicode caption styles and bundled fonts | **DONE** | Implementation and automated verification are complete. `lib/captions/document.ts` provides the versioned global/per-cue style model, migration, resolution and reset semantics; `commands.ts` records each change as one undo step and coalesces a slider drag. `fontInventory.ts` records Inter 4.001 and Noto Sans Sinhala 2.006 paths, SHA-256 hashes, encodings, verified 400/700 weights, sources and SIL OFL licensing; `fontLoader.ts` loads only bundled URLs and caches by font ID plus binary hash. `StyleInspector.tsx` provides accessible Styles/Fonts and Global/Selected-cue scopes with a live shared-renderer preview. `canvasRenderer.ts` applies the full property set through the preview/export path, splits Sinhala/Latin runs without breaking grapheme clusters, wraps without splitting tokens and caches prepared layout. Unit tests and the two Playwright snapshot captures pass. Owner approved `caption-style-inspector-light-win32.png` and `caption-style-inspector-dark-win32.png` on 2026-10-20. |
| 3.2 Caption positioning and safe zones | **DONE** | Implementation and automated verification are complete. Caption document v3 migrates v1/v2 data and stores normalized X/Y plus explicit frame-clamp and safe-zone-snap settings; new documents default to the lower safe zone. `placement.ts` is shared by preview and export and includes the complete background/outline/shadow box in clamp, snap and warning calculations. The existing 9:16 safe rectangle is unchanged. Owner approved the 1:1 rectangle (`0.08`, `0.10`, `0.92`, `0.90`) and 16:9 rectangle (`0.05`, `0.08`, `0.95`, `0.92`) as proposed on 2026-10-20. `PositionInspector.tsx` provides a non-modal placement preview, presets, keyboard-operable X/Y sliders, live percentages and toggles. `VideoStage.tsx` previews two-axis dragging, commits once on pointer-up, cancels with Escape and exposes safe-zone warnings. Unit tests, three-ratio Sinhala/English draw-call pixel parity, and both-theme Playwright snapshot captures pass. Owner approved `caption-position-inspector-light-win32.png` and `caption-position-inspector-dark-win32.png` on 2026-10-20. |
| 3.3 Active-word highlighting and Display inspector | **DONE** | Implementation and automated verification are complete through commits `fd15a30`, `22e5818`, and `f91f306`. Caption document v4 migrates v1-v3 data and stores solid active-word text and optional box settings with validated defaults, reset, one-step reducer history, and slider-interaction coalescing. The shared cached renderer selects a word on an inclusive-start/exclusive-end interval, preserves whitespace tokens and grapheme clusters, draws the active box only behind the active token, and uses normal text when no word is active. The non-modal Display inspector owns the single Auto/2/3/4/5 grouping control, provides accessible named swatches with a non-color selected mark, keeps Gradient disabled and labeled `after export parity`, and exposes box controls. The editor displays an accessible `Approximate word timing` label for a visible approximate cue. Unit, renderer parity/performance, component, keyboard, and Playwright tests pass. The owner approved `caption-display-inspector-light-win32.png`, `caption-display-inspector-dark-win32.png`, `editor-loaded-light-desktop-production-csp-win32.png`, and `editor-loaded-dark-desktop-production-csp-win32.png` on 2026-10-23; the loaded-editor mobile baselines did not change. |
| 3.4 Caption entrance transitions | **DONE** | Implementation and automated verification are complete through commits `4aae523`, `805b3df`, `1584944`, and `8161811`. Caption document v5 migrates v1-v4 data and stores a validated global None/Soft rise/Fade/Pop/Slide up transition with entrance duration and 0.5x-2x speed. Existing `transitionOverride` supplies a full per-cue override with reset-to-global; reducer commands are undoable and coalesce a slider pointer interaction into one history step. `transitions.ts` contains the deterministic easing/progress function and constants. Effective entrance duration is capped at 50% of cue duration, so a 300 ms cue is fully static after at most 150 ms. `canvasRenderer.ts` draws the source video first, then applies opacity/scale/translation only to the complete caption graphics; nested background and active-word box opacity multiply the entrance opacity. Preview and export use the same timestamp-driven code. `TransitionInspector.tsx` provides the non-modal global/selected scope, five keyboard-operable English/Sinhala preview cards, duration and speed controls with numeric values and a labeled 1x tick, Reset, and a preview-only reduced-motion option that is never sent to export. Model, progress, migration, undo/reset, three-time/effect preview-export parity, Sinhala/wrapped-highlight, scrub determinism, reduced-motion boundary, keyboard, and Playwright tests pass. The owner approved `caption-transitions-inspector-light-win32.png` and `caption-transitions-inspector-dark-win32.png` on 2026-10-23. |
| 3.5 CaptionDeck templates and user presets | **DONE** | Application implementation and offline verification are complete through commits `09fb174`, `1392227`, `01aeef8`, `9d6384a`, `d3e6b9d`, and the template-application follow-ups. Six frozen Unicode-only template configurations cover None/default, clean white, green spoken-word, orange/red, cyan box and gold block; their colors remain labeled proposed. Applying a template to all captions copies style, highlight, position, grouping and transition into the document as one undoable command, optionally clearing per-cue overrides. If regrouping is unsafe, the other settings still commit, cues remain unchanged, and the inspector announces the actual partial outcome. The Templates pane can instead apply style, highlight and transition as overrides on the selected cue in one undoable step; project-wide position and grouping remain unchanged. Applied/customized state uses canonical structural comparison and follows undo/redo. Versioned presets validate and migrate strictly, reject unknown/newer versions, and show visible font fallback notices. Authenticated list/create/duplicate/rename/delete routes are non-enumerating and keep service-role access server-only. The Styles inspector exposes Templates/Styles/Fonts/Presets, including loading/empty/error states and confirmed deletion. Shared-renderer parity passes for all six templates across Sinhala, English, mixed text and three times. Owner evidence records migration `20261021044251_phase3_caption_presets_hardening.sql` applied to the linked database on 2026-10-21, with the dry run listing it as the sole pending migration and the afterward migration list showing local/remote parity. The corrected read-only verification returned 8/8 PASS, and the opt-in live suite passed 3/3. The owner approved the refreshed Templates inspector snapshots, the other six light/dark Styles/Fonts/Presets sub-tab snapshots, both template-readability gallery snapshots, and the bright/dark/skin-tone/product-shelf real-frame readability review for all six Unicode templates on 2026-10-23. No FM/4u or cursive template is included, per the approved Unicode-only scope. |
| 3.6 Stage 1 timeline and per-caption position | **DONE** | Commit `7551d65` adds the accessible draggable timeline ruler, pointer-anchored wheel/pinch zoom and horizontal pan, document v8 per-cue position overrides with strict v1-v7 migration, global/selected position editing and reset, resolved shared preview/export placement, template/preset override preservation, and undo/redo shortcut discoverability. Typecheck, lint, 1,011 offline tests, and the seven targeted Playwright checks pass. The owner approved the six refreshed light/dark Position, Templates and Presets inspector baselines on 2026-10-24. Before Stage 2, a stale SRT-import locator reproduced in three editor-shell runs; test-only commit `964fd7b` aligned it with the explicit source-choice UI, after which three consecutive full runs passed 28/28 each (84/84 total). |
| 3.6 Stage 2A expanded Unicode templates | **DONE** | Commit `991d129` adds twelve proposed-color Unicode-only templates, bringing the frozen catalog to 18. Every entry defines style, highlight, position, grouping and transition and passes strict preset validation. The bounded template grid is browser-tested through its last card. Shared-renderer parity covers all 18 templates at 9:16, 1:1 and 16:9 with Sinhala, English and mixed text at three times. The readability gallery covers bright, dark, skin-tone and product-shelf frames and now repaints only after verified bundled-font readiness. Typecheck, lint, 1,023 offline tests and five targeted Playwright checks pass. The owner approved the refreshed light/dark Templates inspector and expanded all-template readability baselines on 2026-10-24. |
| 3.6 Stage 2B style engine upgrades | **DONE** | Commit `aa760b1` adds document v9 and preset v3 with strict migrations; two/three-stop line gradients; glow; numeric shadow presets; per-script and first-word colors; nested global/per-cue overrides; undo/reset and slider coalescing; 7-role, 6-variant immutable template recoloring; and the shared Unicode/FM preview-export renderer path. Active-word colors override gradients. Existing Top/Center/Bottom position presets remain covered. Follow-up commit `2dbafac` groups the Styles inspector into six accessible, keyboard-collapsible cards without changing its model or dispatch behavior; background details are disabled with explanatory copy while mode is None. The Display inspector already uses logical fieldsets and was left unchanged. Typecheck, lint, 1,046 offline tests, three targeted inspector Playwright checks, and the real-browser worst-case benchmark pass. Gradient-plus-glow cached draw p95 was 0.4 ms and incremental glow p95 was 0.3 ms against the 13.3 ms total / 1.7 ms incremental 60 fps gates. The owner approved the refreshed light/dark Templates and Styles inspector baselines and the grouped Styles inspector layout on 2026-10-24. |
| 3.6 Stage 2C advanced Unicode templates | **DONE** | Commit `9899265` adds twelve original templates built on the Stage 2B engine, bringing the frozen catalog to 30. Every new entry has a gradient, glow, first-word accent, active-word block, position, grouping, transition, six immutable color variants, and the `Proposed colors` label. Template cards animate word timing through the shared renderer with a loop pause and reduced-motion static fallback. The grouped Styles inspector exposes the applied values. Shared-renderer parity covers all 30 templates at three ratios, text classes, and times; the readability gallery covers all 30 on bright, dark, skin-tone, and product-shelf frames. Typecheck, lint, 1,061 offline tests, and five targeted Playwright checks pass. The owner approved the refreshed light/dark Templates inspector and all-template readability baselines on 2026-10-24, subject to strengthening Soft Editorial's outline. Commit `4a78400` increased only that template's outline from 0.11 em to 0.16 em, verified all six variants, and regenerated only its readability rows; the conditional approval is satisfied. |
| 3.6 Stage 2D English and Unicode Sinhala fonts | **DONE** | Commit `ffc53af` adds all 41 requested Fontsource 5.3.0 English families, the 29 unchanged owner Sinhala binaries (28 families), Noto Serif Sinhala and Gemunu Libre. Document v10/preset v4 split English and Sinhala font selection with strict migrations, global/per-cue editing, real weights only, on-demand hash-keyed loading, visible failure, and export readiness. Nirmala is excluded and the 88 Legacy-other files remain deferred to Stage 2E. Stage 2F commit `cc4ed1a` records the owner-confirmed AF Sigiri/AFSandarenu shaping defects and hides those two entries from the picker while retaining their binaries and contact-sheet rows; Atlas-Chirani remains available with a Decorative tag. The expanded consonant/sign check and shared-renderer parity tests pass. The owner approved the refreshed Fonts/Templates inspector and Sinhala contact-sheet baselines on 2026-10-24. |
| 3.6 Stage 2E-2 enabled legacy-font catalog | **IMPLEMENTED; retained-font reviews and refreshed snapshots pending** | Feature commit `d024394` enabled the Chromium-loadable catalog; owner-decision follow-up `4db8c6e` rejects and unbundles Aloka, H. Somananda, and Wije 4-8. The final enabled set is 113 exact-deduplicated binaries totaling 11,375,280 bytes. The three browser-rejected binaries remain hidden. Stable IDs, aliases, hashes, sizes, licenses, cmap key coverage, owner-pending state, and rejected records/reasons are in `data/fonts/legacy-font-bundled-inventory.json`. The picker groups FM/4u/Other below Unicode and loads only on selection; missing keys and rejected saved IDs visibly fall back rather than crash. Chromium rendered golden sentence 1 in all 113 fonts; the largest binary's refreshed local cold load was 31.5 ms. Typecheck/lint pass, Vitest passes 1,092 with 53 opt-in skips, and targeted Chromium checks pass 4/4. The refreshed light/dark Fonts-inspector baselines were pixel-identical and remain PENDING owner approval; retained per-font reviews also remain PENDING. |
| 3.6 Stage 2F editor-shell polish and font defect fixes | **DONE; label follow-up snapshots pending** | Commit `cc4ed1a` adds the three-zone responsive top bar, centered Undo/Redo pill, accessible account/theme/sign-out menu, desktop-stable inspector panels, grouped Captions actions/import, and full-width searchable categorized font cards. Timeline duplicate history buttons are removed while shortcuts remain. AF Sigiri and AFSandarenu are hidden with recorded owner-confirmed reasons; the contact-sheet matrix tests every consonant/sign pair. Typecheck, lint, 1,077 offline tests, and 37 targeted browser checks pass after a transient auth-stub retry. The owner approved the refreshed light/dark top-bar, Captions, Templates, Styles, Fonts, Presets, Display, Transitions, Position, and Sinhala contact-sheet baselines on 2026-10-24. Follow-up commit `1cee226` shortens the two legacy source labels without changing behavior; only the refreshed light/dark Captions inspector baselines are PENDING owner approval. |
| 3.6 Stage 2G MP4 export options | **IMPLEMENTED; snapshots pending owner approval** | Commit `732aaab` adds Original/1080p/720p (short-side) resolution and High/Medium/Low quality choices, disables upscaling, preserves aspect ratio with even dimensions, reports estimated size and remembers the last confirmed local choice. The exporter retains MP4 H.264/AAC, source audio, frame rate, rotation metadata and duration while scaling captions through the shared renderer. Unit and component tests cover sizing, bitrates, storage, keyboard and disabled states; renderer parity covers Unicode, FM Abhaya, 4u and Other legacy fonts at all three resolutions. A nine-output golden-fixture run passed every resolution/quality combination and verified codecs, dimensions, playability, frame rate, rotation and duration. Typecheck/lint pass, Vitest passes 1,103 with 53 opt-in skips, export-option Playwright passes 4/4, existing export proof passes 2/2, and production CSP passes 1/1 with zero violations. See `Test/evidence/export_options.md`; the light/dark dialog snapshots remain PENDING owner approval. |

## Automated evidence

- Document migration, style resolution, cue/global reset, undo and slider-drag
  coalescing: `lib/captions/document.test.ts` and `commands.test.ts`.
- Exact font-binary hashes, catalog restrictions and license notices:
  `lib/fonts/fontInventory.test.ts`.
- Bundled `FontFace` load, promise reuse, readiness and failure/retry:
  `lib/fonts/fontLoader.test.ts`.
- Sinhala, English and mixed-script run layout, cached measurement, grapheme
  preservation and complete paint properties: `canvasRenderer.test.ts`.
- Shared preview/export clock and renderer path: `timingParity.test.ts`.
- Inspector scopes, reset dispatch, font support state, keyboard semantics and
  both themes: `StyleInspector.test.tsx` and `tests/editor-shell.spec.ts`.
- Position migration, defaults and normalized validation: `document.test.ts`
  and `commands.test.ts`.
- Complete-box clamp, disabled clamp, safe-zone snap and warnings at 9:16,
  1:1 and 16:9: `placement.test.ts` and `canvasRenderer.test.ts`.
- Preview/export placement parity at all three ratios with Sinhala and English:
  `placementParity.test.ts`.
- Presets, sliders, toggles, one-commit drag, Escape cancellation, keyboard
  paths and both themes: `PositionInspector.test.tsx`, `VideoStage.test.tsx`
  and `tests/editor-shell.spec.ts`.
- Version-safe highlight migration, validation, defaults, reset, undo and
  slider-interaction coalescing: `lib/captions/document.test.ts` and
  `lib/captions/commands.test.ts`.
- Boundary selection, wrapped Sinhala/mixed token integrity, active-word box
  bounds, no-active-word fallback, three-time preview/export parity and cached
  300-frame rendering: `lib/renderer/highlightRenderer.test.ts`.
- Named swatches, non-color selected state, disabled Gradient boundary, box
  controls, single grouping control, keyboard operation, approximate-timing
  label and both themes: `DisplayInspector.test.tsx` and
  `tests/editor-shell.spec.ts`.
- Version-safe transition migration, validation, global/per-cue scope, reset,
  undo and slider coalescing: `document.test.ts`, `commands.test.ts`, and
  `TransitionInspector.test.tsx`.
- Fixed-time progress for all effects and speeds, the 300 ms cue cap, easing,
  and reduced-motion bypass: `lib/captions/transitions.test.ts`.
- Caption-only transforms, source-video isolation, scrub determinism,
  Sinhala/wrapped highlight preservation, and preview/export parity at three
  times for every effect: `lib/renderer/transitionRenderer.test.ts`.
- Inspector cards, numeric controls, 1x tick, scope/reset, keyboard operation,
  reduced-motion preview copy, and both themes: `TransitionInspector.test.tsx`
  and `tests/editor-shell.spec.ts`.
- Immutable template data, strict preset validation/migration/fallbacks,
  partial-safe all-caption application, selected-cue style/transition application,
  actual outcome notices, canonical Applied/customized state, and exact undo:
  `presets.test.ts`, `structuralEqual.test.ts`, and `StyleInspector.test.tsx`.
- Preview/export parity for every built-in template with Sinhala, English and
  mixed text at three times: `lib/renderer/templateRenderer.test.ts`.
- Preset database constraints, cap serialization and browser-role denial:
  `captionPresetMigration.test.ts` and the opt-in
  `tests/caption-presets-live.test.ts` (live run PENDING owner action).
- Authenticated non-enumerating routes and browser client error mapping:
  `app/api/caption-presets/**/*.test.ts` and `presetClient.test.ts`.
- Template/preset CRUD UI, fallback notice, keyboard-accessible sub-tabs and
  both-theme captures: `StyleInspector.test.tsx`, `editor-shell.spec.ts`, and
  `template-readability.spec.ts`.

## Phase 3.5 owner database evidence (2026-10-21)

- **Migration parity: PASS.** The dry run listed
  `20261021044251_phase3_caption_presets_hardening.sql` as the only pending
  migration. The owner applied it to the linked database, and the afterward
  migration list showed it on both the local and remote sides.
- **Read-only verification: PASS.** The owner ran
  `supabase/verification/phase3_presets_readonly.sql`; 8 of 8 checks passed:
  `caption_presets_table`, `constraints` (the four new constraints plus the
  unique-name constraint), `current_invalid_rows` (0),
  `current_owner_counts` (maximum 0), `limit_function_security` (`postgres`
  owner, empty `search_path`, security definer), `limit_trigger` (1),
  `owner_policies` (4), and `rls_enabled`. The first run failed with PostgreSQL
  error `42883` because it used `pg_catalog.coalesce`; commit `d3e6b9d` fixed
  the verification query to use plain `coalesce`.
- **Opt-in live suite: PASS.** At about 05:30 UTC (11:00 local),
  `tests/caption-presets-live.test.ts` passed 3, failed 0, skipped 0. It covered
  cross-user denial, name/size/version rejection, and the 50-preset cap.
- **Owner snapshot and readability review: APPROVED (owner, 2026-10-23).** This
  covers the refreshed Templates inspector snapshots, the other six light/dark
  Styles/Fonts/Presets sub-tab snapshots, both template-readability gallery
  snapshots, and all six Unicode templates on bright, dark, skin-tone and
  product-shelf frames.

Phase 3 is **COMPLETE**. The owner approved the legacy-weight behavior on
2026-10-23: FM Abhaya remains Regular 400 by design while selected weight applies
to Inter and the Noto Sans Sinhala fallback.

## Phase 3A owner visual evidence (2026-10-23)

- **APPROVED (owner, 2026-10-23):**
  `caption-fonts-inspector-light-win32.png` and
  `caption-fonts-inspector-dark-win32.png` for the Phase 3A.3 FMAbhaya Fonts
  inspector.
- **APPROVED (owner, 2026-10-23):** `legacy-typing-light-win32.png`,
  `legacy-typing-dark-win32.png`, `legacy-paste-light-win32.png`, and
  `legacy-paste-dark-win32.png` for the Phase 3A.5 typing and paste previews.
- These approvals do not close the separate Phase 3A pending items: golden
  sentences 1, 4, 7 and 10 and the benchmark on a supported physical phone
  remain **PENDING (owner action)**; the physical-phone benchmark is
  non-blocking. The rare-letter keys were subsequently
  owner-confirmed in Word and implemented in mapping version 8.

## Phase 3 acceptance status

| §8.6 criterion | Status | Evidence / remaining boundary |
|---|---|---|
| Sinhala, English and mixed shaping | **DONE** | Grapheme-safe renderer and template parity tests cover all three text classes. |
| Preview/export equivalence for style, highlight, position and transition | **DONE** | Shared renderer parity suites include every built-in template and each underlying control family. |
| Grouping preserves tokens and timing provenance | **DONE** | `regroupCues.test.ts` and the one-step template application test preserve token order and grouping semantics. |
| Predictable global/per-caption reset | **DONE** | Reducer and inspector tests cover property, cue and transition resets. |
| Safe-zone warnings at 9:16, 1:1 and 16:9 | **DONE** | Placement and renderer tests cover all approved rectangles. |
| Approximate timing label and highlight parity | **DONE** | Display and highlight renderer tests cover label, color and box parity. |
| Consistent non-modal inspector shell | **DONE** | All five editor tabs share the same inspector shell; keyboard and editor-shell tests verify transport/timeline remain available. |
| Complete keyboard/data states and dark/light regression coverage | **DONE** | Automated keyboard and loading/empty/error coverage passes; the owner approved the Phase 3.3, 3.4 and 3.5 light/dark snapshots on 2026-10-23. |
| Proposed footage styles pass real-frame readability review | **PARTIAL** | The owner approved all 30 Unicode templates on representative bright, dark, skin-tone and product-shelf frames by 2026-10-24, including the adjusted Soft Editorial treatment. The FMAbhaya portion remains tracked under Phase 3A. |
| Legacy weight controls and no silent fallback | **DONE** | **APPROVED (owner, 2026-10-23).** FM Abhaya is Regular 400 only by design: the renderer forces weight 400 and disables italic for FM runs, while the Styles inspector states, “FM Abhaya is available only at Regular 400. The selected weight applies to Inter and the Noto Sans Sinhala fallback.” The owner verified in the editor with Bold 700 selected that Latin text became bold while Sinhala remained regular. |

## Explicitly outside pieces 3.1-3.5

- FM/4u legacy fonts and conversion.
- Gradients.
- Manual word-boundary editing.
- Applying the preset migration and collecting live database evidence (owner action).

Stage 4b-3a word-timing engine evidence: [`word_edit_4b3a.md`](./word_edit_4b3a.md) (implemented and locally verified 2026-10-26; its word-strip UI is now recorded in Stage 4b-3b below).

Stage 4b-3b word-strip evidence: [`word_strip_4b3b.md`](./word_strip_4b3b.md) (implemented and locally verified 2026-10-26; refreshed light/dark snapshots are APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo)).

Stage 4b-3c word-timing polish evidence: [`word_timing_polish_4b3c.md`](./word_timing_polish_4b3c.md) (implemented and locally verified 2026-10-26; all listed snapshots are APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo)).

Stage 4c Voice Sweep template evidence: [`templates_4c.md`](./templates_4c.md) (32-template catalog locally verified 2026-10-26; proposed colors remain PENDING owner approval; four template snapshots are APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo)).
