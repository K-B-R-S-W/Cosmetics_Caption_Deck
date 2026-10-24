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

## Stage 2: expanded Unicode template catalog

Status: **IMPLEMENTED; visual approval PENDING (owner action)**.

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

The following regenerated baselines are **PENDING (owner action)**:

- `caption-templates-inspector-light-win32.png`
- `caption-templates-inspector-dark-win32.png`
- `caption-template-readability-light-win32.png`
- `caption-template-readability-dark-win32.png`

The readability baselines include the original six and all twelve new
templates on each of the four representative frame types. No visual approval
is inferred from the passing screenshot regression test.

## Later stages

- Stage 3 (more transitions): **NOT STARTED**.
- Stage 4a-4d (voice sweep and timing): **NOT STARTED**.
