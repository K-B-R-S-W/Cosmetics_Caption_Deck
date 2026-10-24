# Phase 3.6 evidence

## Stage 1: timeline and per-caption position

Status: **DONE; owner visual approval recorded 2026-10-24**.

Feature commit: `7551d65`.

### Implemented

- The timeline ruler is a pointer-draggable, keyboard-operable seek slider. Its
  time calculation includes the timeline zoom and horizontal scroll offset.
- Wheel and trackpad zoom use the existing document zoom state, remain within
  the existing minimum and maximum, and preserve the time under the pointer.
  Shift-wheel and horizontal wheel input pan. Wheel input is ignored during a
  cue drag or resize and counts as manual scrolling for auto-follow behavior.
- Project document version 8 adds optional per-cue position overrides. The
  migration accepts every prior version (1-7), and a cue without an override
  continues to resolve to the global position.
- The Position inspector and video-stage drag support Global and Selected cue
  scope. Selected overrides reset to global; global reset remains available.
- Template and preset application preserves position overrides unless the
  explicitly labeled clear-overrides option is selected.
- `toRenderCaptions()` resolves each cue's position, so preview and MP4 export
  consume the same placement. Clamp, snap, and safe-zone warnings therefore
  use the resolved active-cue position.
- Undo and redo buttons and the shortcuts dialog disclose Ctrl/Cmd+Z,
  Ctrl+Y, and Ctrl/Cmd+Shift+Z without changing native text-field undo.

### Automated verification (2026-10-24)

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS, 1,011 passed and 53 opt-in tests skipped.
- Targeted Playwright Stage 1 run: PASS, 7 passed. It covers the two Position
  inspector baselines, selected-cue position scope, ruler seek, pointer-anchored
  wheel zoom, Shift-wheel pan, zoom buttons, waveform redraw scale, video-stage
  selected-cue drag, and the affected Templates/Presets inspector baselines.
- Before Stage 2, three consecutive full editor-shell runs reproduced the same
  SRT test failure (27 passed, 1 failed per run). The page's accessibility tree
  showed that the 18.4-second fixture, waveform, and caption controls were
  ready; the failure was a stale test locator for the pre-legacy-import button
  and file-input names, not a fixture-readiness timeout.
- Test-only commit `964fd7b` aligned the test with the explicit Unicode source
  choice and current `Import SRT` / `Choose SRT file` names. Three consecutive
  full reruns then passed 28 of 28 tests each (84 of 84 total), so the failure
  did not recur.

### Snapshot approval

The owner approved the following regenerated baselines on **2026-10-24**:

- `caption-position-inspector-light-win32.png`
- `caption-position-inspector-dark-win32.png`
- `caption-templates-inspector-light-win32.png`
- `caption-templates-inspector-dark-win32.png`
- `caption-presets-inspector-light-win32.png`
- `caption-presets-inspector-dark-win32.png`

The Templates and Presets images changed only because the explicit clear option
now says that position overrides are included. Timeline and waveform baselines
did not change.

## Stage 2A: expanded Unicode template catalog

Status: **DONE; inspector and expanded readability snapshots APPROVED (owner, 2026-10-24)**.

Feature commit: `991d129`.

### Implemented

- Twelve proposed-color, Unicode-only templates extend the original six:
  Soft Shadow, Bold Impact, Classic Subtitle, News Strip, Beauty Pastel,
  Highlighter, Karaoke Pop, Minimal Lower Third, Big Centered Emphasis, Mono
  Dark Box, Sunrise Gold, and Spoken Teal.
- Every template defines style, highlight, position, grouping, and transition,
  uses only bundled Inter/Noto Sans Sinhala rendering, and passes the strict
  preset validator. The complete 18-item catalog remains deeply immutable.
- The inspector grid has a bounded, token-styled scroll area. A browser test
  verifies all 18 cards exist and the final card can be scrolled into view.
- Shared-renderer preview/export parity covers every template at 9:16, 1:1,
  and 16:9 with Sinhala, English, and mixed text at three cue times.
- The development readability gallery renders all 18 templates over bright,
  dark, skin-tone, and product-shelf frames. Its canvases now invalidate and
  repaint after the bundled Unicode fonts become ready, preventing cached
  fallback-font measurements from making snapshots timing-dependent.

### Automated verification (2026-10-24)

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS, 1,023 passed and 53 opt-in tests skipped.
- Targeted Playwright Stage 2 run: PASS, 5 passed. It covers both-theme
  Templates inspector baselines, both-theme all-template readability
  galleries, and scrolling through the complete 18-template catalog.

### Snapshot approval

The owner approved these regenerated inspector baselines on 2026-10-24:

- `caption-templates-inspector-light-win32.png`
- `caption-templates-inspector-dark-win32.png`

The owner approved the following expanded readability baselines on 2026-10-24:

- `caption-template-readability-light-win32.png`
- `caption-template-readability-dark-win32.png`

The readability baselines include the original six and all twelve new
templates on each of the four representative frame types. Their approval was
reconfirmed through the Stage 2C review below.

## Stage 2B: style engine upgrades

Status: **DONE; refreshed visual baselines APPROVED (owner, 2026-10-24)**.

Feature commit: `aa760b1`.

### Implemented

- Caption document version 9 and style-preset version 3 add a solid or
  line-box linear-gradient fill with two or three stops and a 0-360 degree
  angle, optional per-script colors, an optional first-word accent, glow, and
  named shadow presets whose numeric values remain editable. Strict migrations
  cover document versions 1-8 and preset versions 0-2. Version-8 word grouping
  is preserved.
- Global and selected-cue style patches use the reducer, remain undoable, and
  coalesce a slider pointer interaction into one history step. Nested gradient
  and glow overrides resolve without mutating the global style.
- The shared preview/export renderer spans gradients across each line, draws
  glow behind the fill, keeps outline/shadow/background unchanged, and applies
  active-word text or box colors over gradients. Unicode and FM Abhaya paths
  share the same implementation. First-word and per-script colors are applied
  at prepared-run boundaries without splitting graphemes.
- The existing Top, Center and Bottom buttons beside X/Y positioning were
  retained and remain covered by `PositionInspector.test.tsx`; no duplicate
  position controls were added.
- Each of the 18 immutable templates now contains seven named color roles and
  six immutable color variants. The Templates inspector can apply a variant,
  edit a role, or reset to the template's original roles. Recoloring changes
  only style/highlight colors as one undoable step; timing, layout, grouping,
  transitions, and per-cue overrides remain unchanged.
- A development-only real-browser benchmark measures the existing 200-code-
  point, 100-grapheme, 50-run, two-line worst-case caption on a 1920x1080
  canvas. It is not part of production routing.

### Automated verification and measured cost (2026-10-24)

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS, 1,043 passed and 53 opt-in tests skipped.
- Shared-renderer parity covers Unicode and FM Abhaya at 9:16, 1:1 and 16:9,
  with Sinhala, English and mixed text at three cue times.
- Targeted inspector visual run: PASS, 2 passed (light and dark).
- Browser benchmark: PASS in Headless Chrome 153 on Windows, 12 logical CPUs,
  16 GiB reported device memory. Baseline cached draw p50/p95/max was
  0.1/0.2/0.3 ms. Gradient-plus-glow cached draw p50/p95/max was
  0.2/0.4/345.5 ms. Incremental glow cost p50/p95/max was
  0.1/0.3/345.4 ms. The isolated maximum spikes occurred twice and are
  reported rather than hidden; the existing p95 gates passed: incremental
  cost <= 1.7 ms and total canvas work <= 13.3 ms at the 60 fps budget (and
  therefore the 30 fps gates also pass).

### Snapshot approval

The owner approved the following regenerated baselines on 2026-10-24:

- `caption-templates-inspector-light-win32.png`
- `caption-templates-inspector-dark-win32.png`
- `caption-styles-inspector-light-win32.png`
- `caption-styles-inspector-dark-win32.png`

### Styles inspector layout follow-up

Status: **DONE; grouped layout and refreshed visual baselines APPROVED (owner, 2026-10-24)**.

Feature commit: `2dbafac`.

- The existing Styles controls are arranged in six token-styled, accessible
  collapsible cards: Text, Fill and color, Outline, Shadow, Glow, and
  Background. The Global/Selected scope and live preview remain above them.
- Text and Fill and color start open. The other cards start open only when
  their resolved values differ from the default style; their local open state
  is not written to the caption document.
- Each heading is a native button with `aria-expanded` and `aria-controls`.
  Browser coverage verifies Enter-key collapse/expand behavior.
- Background mode remains reachable when the card is open. With mode None,
  color, opacity, padding, and radius remain visible but disabled alongside an
  explanatory helper; Box and Pill enable them without changing their labels.
- Existing control labels and dispatch behavior are unchanged. The Display
  inspector was intentionally left alone because it already separates the
  highlight mode and named swatches into fieldsets and does not have the same
  long flat-list problem.
- `npm run typecheck` and `npm run lint`: PASS. `npm test`: PASS, 1,046 passed
  and 53 opt-in tests skipped. Targeted Playwright: PASS, three checks (one
  keyboard/background behavior test and two theme snapshots).

The owner approved the grouped Styles inspector layout and the refreshed
`caption-styles-inspector-light-win32.png` and
`caption-styles-inspector-dark-win32.png` baselines on 2026-10-24.

## Stage 2C: advanced templates built on the style engine

Status: **DONE; refreshed visual baselines APPROVED (owner, 2026-10-24)**.

Feature commit: `9899265`.

- Twelve original Unicode-only templates extend the frozen catalog from 18 to
  30: CaptionDeck Radiant Gold, Silver Edge, Ember Block, Cyan Halo, Lime
  Pulse, Clean Bold, Soft Editorial, Mint Aura, Crimson Spark, Midnight Neon,
  Cream Classic, and Sunlit Marker.
- Every Stage 2C entry defines a linear gradient, non-zero glow, first-word
  accent, active-word block, position, grouping, transition, and six immutable
  color variants. Their footage colors remain labeled `Proposed colors`.
- Applying a Stage 2C template uses the existing one-step template command.
  The grouped Styles inspector resolves its Text, Fill and color, Outline,
  Shadow, Glow, and Background values; component coverage checks the complete
  Midnight Neon configuration through those sections.
- Template cards animate the sample words by advancing timestamps through the
  shared `paintFrame` renderer, loop after a 900 ms pause, and render a stable
  frame when `prefers-reduced-motion: reduce` is active. No separate card
  drawing path was added.
- Shared-renderer preview/export parity covers all 30 templates at 9:16, 1:1,
  and 16:9 with Sinhala, English, and mixed text at three cue times. The
  readability gallery covers all templates over bright, dark, skin-tone, and
  product-shelf frames.
- `npm run typecheck` and `npm run lint`: PASS. `npm test`: PASS, 1,061 passed
  and 53 opt-in tests skipped. Targeted Playwright: PASS, five checks (two
  Templates inspector snapshots, catalog count/scroll, and two readability
  galleries).

### Snapshot approval

The owner approved the following refreshed baselines on 2026-10-24, subject to
the Soft Editorial adjustment completed in commit `4a78400`:

- `caption-templates-inspector-light-win32.png`
- `caption-templates-inspector-dark-win32.png`
- `caption-template-readability-light-win32.png`
- `caption-template-readability-dark-win32.png`

- Soft Editorial's outline increased from 0.11 em to 0.16 em without changing
  its colors or soft treatment. All six variants retain that width, and shared
  renderer parity still passes.
- Only the Soft Editorial rows changed in the two readability baselines; the
  Templates inspector baselines did not require regeneration.
- The final light and dark readability sheets pass after regeneration, so the
  conditional owner approval is recorded as satisfied.

## Later stages

- Stage 2D (English and Unicode Sinhala fonts): **NOT STARTED**.
- Stage 2E (remaining legacy-font QA): **NOT STARTED**.
- Stage 3 (more transitions): **NOT STARTED**.
- Stage 4a-4d (voice sweep and timing): **NOT STARTED**.
