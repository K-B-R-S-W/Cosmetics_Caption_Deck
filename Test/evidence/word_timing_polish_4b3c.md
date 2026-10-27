# Stage 4b-3c: word timing polish

Date: 2026-10-26  
Feature commit: `7d07178`

## Changes and scope

- `WordStrip.tsx`: added Zoom to this caption and Back to previous zoom;
  real offset/speed text; a compact header without the duplicate automatic
  sentence; a footer that remains visible while the timeline scrolls.
- `Timeline.tsx`: added UI-only caption zoom calculation and temporary zoom /
  scroll restoration. These actions never call the document zoom callback.
- `WordTimingControls.tsx`: short Offset / Speed labels, signed milliseconds,
  two-decimal speed, one hint per control, and aligned slider/number rows.
  Existing accessible input names and reset actions are preserved. Offset
  remains a native number input, including its keyboard stepping behavior.
- `app/styles.css`: one shared helper-text rule, themed panel sliders, the
  compact fixed-height lane, and responsive Word timing control rows.
- Updated component, interaction, performance and editor-shell tests, plus
  the 18 affected inspector/timeline images listed below.

No document field, version, command, planner, renderer, exporter, backend,
mapping, font loading, template or preset was changed. Stage 4c was not started.

## Zoom and lane behavior

The shortest stored word determines the required zoom: minimum chip width
`44 px / word duration / 48 pixels per second`. Zoom rounds upward to avoid a
floating-point result fractionally below 44 px, and clamps at the existing
maximum `8` (800%). The caption starts in view with a 32 px margin. At the cap,
the strip explains: "Maximum zoom reached. Some words are still too short to
edit here."

The previous zoom and horizontal scroll are captured once, retained across
further caption zooms, and restored by Back to previous zoom. Zoom, restore,
and subsequent zoom controls while this temporary view is active use local
component state. They create no document, undo-history or autosave change.
Keyboard focus moves to Back after zooming and returns to Zoom after restore;
the result is announced politely.

The strip remains 88 px high across empty, narrow-word and chip states. Its
header is 32 px, the chip/message lane is 32 px, and the two-line footer is
24 px. Chips are 28 px high. Reset and the Automatic / Hand-edited label stay
on the header row. The disabled reset button retains its accessible title
reason; the duplicate visible "Already automatic." sentence was removed.

Offset/speed text appears only for a non-default resolved value, for example
"Offset +100 ms, speed 0.80× is applied after these edits." Ghost markers and
stored timing behavior are unchanged. No new Display navigation callback was
introduced; the existing WordStrip API had no such navigation action.

## Helper-text audit

`.cd-helper-text` is defined once in `app/styles.css`: `var(--fs-caption)`
(11 px), `var(--text-secondary)`, line-height `1.5`, and margin `0`.
Every current use was checked:

- `DisplayInspector.tsx`: global highlight scope / override count; selected
  cue override / inherited state; the Sweep legacy-font word-fill explanation.
- `WordTimingControls.tsx`: global timing scope / override count; selected
  cue override / inherited state; the Offset hint; the Speed hint; the
  "Word timing only affects Active word and Sweep modes" note.

No other component currently uses this class. Browser tests check the visible
Highlight and Word timing helpers in both themes for 11 px text, 16.5 px line
height, and zero block margin. The Display inspector captures were reviewed
locally for wrapping and spacing; owner approval remains pending.

## Slider audit

All `.cd-panel-range` controls share `accent-color: var(--accent)`, explicit
track and thumb styling for Chromium and Firefox, and a visible token-based
focus ring. Tracks use `--text-secondary`; thumbs use `--accent` with a
`--surface-1` separator. The browser checks resolved accent color and at least
3:1 thumb/surface and track/surface contrast in both themes.

Checked callers and layout effects:

- Styles: size, letter spacing, line height, maximum line width, gradient
  angle, outline width, shadow blur/X/Y, glow blur/strength, background
  opacity/padding/radius. Existing grouped cards and labels remain intact.
- Position: X and Y. The placement preview and presets remain intact.
- Transitions: entrance duration and animation speed. Card keyboard behavior,
  selected-cue scope and reset tests remain green.
- Display: active-word box opacity/padding/radius and Sweep edge softness.
  Helpers and the existing non-modal shell remain usable.
- Word timing: offset and speed. Slider and number stay on the same row below
  36 rem; Reset moves to its own row when needed. A 390×844 browser assertion
  checks slider/number vertical alignment. Collapse warnings and the Off-mode
  explanation remain present.

The shared range controls now use a 24 px input height with a 6 px track and
16 px thumb, which changes inspector spacing in the snapshots below. No
control disappeared or required a behavior change.

## Performance comparison

Final full Vitest run, local Windows / Node 22.14.0, 120 samples, p95.
The existing harness uses React server markup and a mock canvas context;
these are CPU costs, not GPU raster or physical-device frame measurements.
Stage 4b-3b comparison values come from `word_strip_4b3b.md`.

- Zoom calculation: **0.0037 ms** (new UI action).
- No-selection strip render: **0.2344 ms**, previously 0.1938 ms.
- 40-word English strip render: **5.3225 ms**, previously 4.9084 ms.
- Long Sinhala strip render: **1.2538 ms**, previously 1.4068 ms.
- Coalesced preview preparation: **0.0077 ms**, previously 0.0078 ms.
- English drag plan + preview paint: **0.1584 ms**, previously 0.1695 ms.
- Sinhala drag plan + preview paint: **0.0860 ms**, previously 0.0622 ms.
- Cached English frame: **0.0959 ms**, previously 0.0554 ms.
- Cached Sinhala frame: **0.0547 ms**, previously 0.0460 ms.

All these measured paths remain below the 13.3 ms frame-work budget used by
the existing performance tests. The selected-English strip render increased
by 0.4141 ms in this run; the Sinhala render decreased by 0.1530 ms. Cached
paint measurements increased by 0.0405 / 0.0087 ms respectively; they are not
claimed to be numerically identical across runs. The timeline/canvas paint
implementation and per-frame canvas work are unchanged. Caption zoom invokes
the existing zoom/waveform layout path only when the user activates it.

An initial full run overlapping Playwright exceeded an unrelated range-timing
performance threshold. No threshold was changed. Final verification ran the
full Vitest suite separately and passed.

## Verification

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npx vitest run --maxWorkers=2 --disableConsoleIntercept`: PASS; 122 files
  passed, 6 opt-in files skipped; 1,397 tests passed and 53 skipped.
- Editor shell: PASS, 53/53; transitions: PASS, 2/2.
- Export options: PASS, **4/4**, including all nine resolution/quality MP4
  combinations. Both export-options snapshots are unchanged.
- Export proof: PASS, 2/2, including audio/container and comparative frames.
- These four specs passed together, one worker: **61/61**.
- Final focused word-strip / zoom / helper / slider rerun: PASS, 10/10,
  including golden-video readiness, keyboard focus handoff, height stability,
  restored scroll, dragging, snapping, keyboard edits, undo/redo and reset.
- Production visual shell: PASS, 18/18. The eight editor baselines passed
  within their existing tolerance and their files are unchanged.
- Enforced production CSP gate: PASS, 1/1; zero violations. The final combined
  production visual/CSP run passed 19/19 without updating snapshots.
- Live tests: not run. No deployment or database action was performed.

## Snapshots — PENDING owner approval

The following 18 changed files are under
`tests/editor-shell.spec.ts-snapshots/`. Every light/dark pair remains
**PENDING (owner action)**:

- `word-timing-strip-light-win32.png`, `word-timing-strip-dark-win32.png`:
  compact chips, tidy header and footer spacing.
- `timeline-light-win32.png`, `timeline-dark-win32.png`: compact empty/message
  lane spacing.
- `waveform-light-win32.png`, `waveform-dark-win32.png`: the same lane spacing.
- `caption-display-inspector-light-win32.png`,
  `caption-display-inspector-dark-win32.png`: helper typography and sliders.
- `caption-display-sweep-inspector-light-win32.png`,
  `caption-display-sweep-inspector-dark-win32.png`: Sweep helper and slider.
- `caption-word-timing-light-win32.png`, `caption-word-timing-dark-win32.png`:
  heading, compact rows, values, hints and themed sliders.
- `caption-position-inspector-light-win32.png`,
  `caption-position-inspector-dark-win32.png`: themed X/Y slider spacing.
- `caption-styles-inspector-light-win32.png`,
  `caption-styles-inspector-dark-win32.png`: themed grouped style sliders.
- `caption-transitions-inspector-light-win32.png`,
  `caption-transitions-inspector-dark-win32.png`: themed duration/speed sliders.

The following eight existing files under
`tests/visual-shell.spec.ts-snapshots/` also remain **PENDING (owner action)**
for this stage's review, even though their files are unchanged:

- `editor-empty-light-desktop-production-csp-win32.png`
- `editor-empty-dark-desktop-production-csp-win32.png`
- `editor-empty-light-mobile-production-csp-win32.png`
- `editor-empty-dark-mobile-production-csp-win32.png`
- `editor-loaded-light-desktop-production-csp-win32.png`
- `editor-loaded-dark-desktop-production-csp-win32.png`
- `editor-loaded-light-mobile-production-csp-win32.png`
- `editor-loaded-dark-mobile-production-csp-win32.png`

No other snapshot changed. Home, login, scrubber, Fonts, Templates, Presets,
range timing, caption inspector, top bar and export-options captures passed
without baseline changes. Automated comparison is not owner visual approval.

## Follow-up: clear stale word-strip zoom notices (2026-10-27)

The caption-zoom notice previously persisted after changing the selected caption,
its words/timing or timeline zoom, so its text could describe an obsolete view.
Timeline now stores each zoom/restore notice with the cue text, bounds, words,
word-timing controls and zoom values it describes, and derives whether it should
be displayed from the current values. Manual zoom buttons and wheel zoom also
clear the stored notice directly. No additional effect was added. The caption
zoom action records its target zoom so its own update preserves the new notice;
Back to previous zoom still restores zoom/scroll and displays its confirmation.

This is UI-only. captionEditingZoom, zoom limits, WordStrip layout and the data
model are unchanged. Behavior tests retain the maximum-zoom explanation and
cover both zoom and restore notices after selection, word text/timing/source,
split/regroup, cue-bound, offset/speed, button/wheel zoom and external zoom
changes, plus persistence through the zoom click and unchanged cue rerenders.

Verification: `npm run typecheck` and `npm run lint` passed. Both Timeline test
files passed (50 tests). Full `npx vitest run --maxWorkers=2 --reporter=dot`
passed: 128 files passed / 6 skipped; 1,524 tests passed / 53 skipped. No snapshot
changed or was updated; earlier pending owner approvals remain pending. No live
tests, SQL, Gemini calls or deployment ran.
