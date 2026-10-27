# Stage 4a-1 voice color sweep evidence

Date: 2026-10-25  
Feature commit: `1357c62`

## Status

Stage 4a-1 is **IMPLEMENTED and locally verified**. It adds project-global voice
color sweep settings only. Per-cue sweep overrides remain explicitly deferred to
Stage 4a-2, and Stage 4b has not started.

The refreshed Display inspector snapshots are **APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo)**.

## Model and migrations

- `PROJECT_DOCUMENT_VERSION` is `14`. Version 13's
  `highlight.enabled: true` migrates to `mode: "active-word"`; `false` migrates
  to `mode: "off"`. Existing active-word color and box values are retained.
- The v14 highlight stores `mode`, active-word settings, `sweptColor`, nullable
  `baseColor`, `direction`, `keepFilled`, and `featherEm`. Validation covers
  every field and constrains `featherEm` to `0..1 em`.
- `PROJECT_STYLE_PRESET_VERSION` is `5`. The shared client/server parser accepts
  and migrates preset versions 0 through 4, while v5 requires the complete new
  highlight shape. No SQL or database schema changed.
- All 30 immutable templates preserve their earlier visible behavior by mapping
  their old enabled/disabled state to `active-word`/`off`. No built-in template
  opts into sweep automatically.
- `setHighlight` and Reset remain reducer commands. Sweep settings participate
  in one-step undo/redo, and one slider pointer interaction coalesces into one
  history entry.

## Shared-renderer rules

- Word progress is independent of entrance transitions: 0 before word start,
  linear over the word interval, and 1 at/after word end.
- The normal pass draws base text and fully completed retained words. Only the
  first in-progress word receives one extra fill-only clipped pass; outline,
  shadow, glow, and background are not repainted or recolored.
- The clip edge snaps to grapheme-cluster midpoints. RTL reverses the swept
  edge. `featherEm` adds a soft color edge inside the same snapped clip.
- A sweep overlays gradient text with the solid swept color. Active-word color
  and its box are deliberately inactive in sweep mode.
- FM Abhaya, 4u, and Other legacy paths treat each word as one atomic prepared
  key sequence. It changes to swept at progress `0.5`, preventing a clip inside
  legacy keys. Unicode words retain grapheme-level progression.
- Typewriter and word-by-word transitions restrict the sweep pass to units
  already revealed by the transition.
- Reduced-motion preview paints all timed words statically in `sweptColor`.
  Captions without word timing retain their base fill and no clip.

## Parity and automated coverage

**PASS.** `lib/renderer/sweepRenderer.test.ts` covers the progress table,
zero-length and overlapping timings, keep-filled on/off, LTR/RTL, hard and soft
edges, 100 Sinhala grapheme-boundary samples, multiline layout, gradient base,
FM Abhaya plus representative 4u and Other legacy fonts, reduced motion,
typewriter/word-by-word composition, and the no-timing fallback.

The shared-renderer trace parity matrix covers three times, Sinhala/English/mixed
text, 9:16/1:1/16:9, and Original/1080p/720p scales. A pre-v14 boolean fixture
and its migrated active-word equivalent produce identical normalized draw and
clip traces. Existing template and export proof suites also remain green.

## Cached-frame performance

Method: after one warm-up, 500 cached `paintFrame` calls per row with a long
two-line Sinhala/mixed caption, two/three-stop gradient fill, outline, shadow,
glow, and box background. The context is the deterministic Vitest mocked canvas,
so these figures isolate JavaScript renderer overhead; the Playwright suites
verify real Chromium behavior separately. `delta` is non-negative sweep overhead
relative to active-word mode at the same time. Zero deltas mean timer noise made
the sweep sample no slower; they are not claimed speed-ups.

Machine: Microsoft Windows 11 Home 10.0.26200; 13th Gen Intel Core i5-13420H;
15.7 GiB RAM; Node 22.14.0. Browser verification used Playwright 1.63.0 with its
bundled Chromium.

| Word point | Feather (em) | Active-word p95 (ms) | Sweep p95 (ms) | Delta (ms) | 60 fps total / incremental | 30 fps total / incremental |
|---|---:|---:|---:|---:|---|---|
| start | 0 | 0.0443 | 0.0466 | 0.0023 | PASS / PASS | PASS / PASS |
| start | 0.25 | 0.0443 | 0.0329 | 0 | PASS / PASS | PASS / PASS |
| middle | 0 | 0.0308 | 0.0245 | 0 | PASS / PASS | PASS / PASS |
| middle | 0.25 | 0.0308 | 0.0272 | 0 | PASS / PASS | PASS / PASS |
| end | 0 | 0.0322 | 0.0218 | 0 | PASS / PASS | PASS / PASS |
| end | 0.25 | 0.0322 | 0.0297 | 0 | PASS / PASS | PASS / PASS |

Every row is below the 60 fps gates (`13.3 ms` total, `1.7 ms` incremental)
and therefore below the 30 fps gates (`26.7 ms` total, `3.3 ms` incremental).
No sweep path was omitted for cost.

## Verification

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS — 106 files passed, 6 opt-in files skipped; 1,232 tests
  passed, 53 skipped. No live tests ran.
- `tests/editor-shell.spec.ts`: PASS — 37/37, including both new sweep visual
  cases and the complete existing editor-shell matrix.
- `tests/transitions.spec.ts`, `tests/export-options.spec.ts`, and
  `tests/export-proof.spec.ts`: PASS — 8/8 combined.
- `npm run test:csp`: PASS — 1/1 with zero production CSP violations.
- Export-options snapshots: unchanged.

## Snapshot review

The following are **APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo)**:

- `tests/editor-shell.spec.ts-snapshots/caption-display-inspector-light-win32.png`
- `tests/editor-shell.spec.ts-snapshots/caption-display-inspector-dark-win32.png`
- `tests/editor-shell.spec.ts-snapshots/caption-display-sweep-inspector-light-win32.png`
- `tests/editor-shell.spec.ts-snapshots/caption-display-sweep-inspector-dark-win32.png`
