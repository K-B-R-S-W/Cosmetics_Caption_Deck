# Phase 3 status

Updated 2026-10-20 through commit `789873a`. No live tests were run.

| Piece | Status | Evidence and remaining boundary |
|---|---|---|
| 3.1 Unicode caption styles and bundled fonts | **PARTIAL** | Implementation and automated verification are complete. `lib/captions/document.ts` provides the version-2 global/per-cue style model, migration, resolution and reset semantics; `commands.ts` records each change as one undo step and coalesces a slider drag. `fontInventory.ts` records Inter 4.001 and Noto Sans Sinhala 2.006 paths, SHA-256 hashes, encodings, verified 400/700 weights, sources and SIL OFL licensing; `fontLoader.ts` loads only bundled URLs and caches by ID plus hash. `StyleInspector.tsx` provides accessible Styles/Fonts and Global/Selected-cue scopes with a live shared-renderer preview. `canvasRenderer.ts` applies the full property set through the preview/export path, splits Sinhala/Latin runs without breaking grapheme clusters, wraps without splitting tokens and caches prepared layout. Unit tests and the two Playwright snapshot captures pass. Owner visual approval of `caption-style-inspector-light-win32.png` and `caption-style-inspector-dark-win32.png` is **PENDING (owner action)**. |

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

## Explicitly outside piece 3.1

- FM/4u legacy fonts and conversion.
- Word highlighting and active-word effects.
- Transitions.
- Templates and user presets.
- Position changes.
- Database migrations.
