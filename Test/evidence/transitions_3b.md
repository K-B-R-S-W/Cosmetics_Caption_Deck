# Stage 3B blur-in and glitch transitions

Date: 2026-10-25
Feature commit: `3c19874`

## Result

Both `blur-in` and `glitch` shipped. They use the existing shared `paintFrame`
renderer for editor preview and MP4 export. The refreshed light and dark
Transitions inspector snapshots are **PENDING owner approval**.

## Document and transition model

- `PROJECT_DOCUMENT_VERSION` is 12. Migration from v11 preserves global and
  per-cue transition data unchanged; the existing strict migration path still
  accepts every older version.
- Blur starts at `0.35 em` of the resolved caption font size, eases to zero,
  and raises opacity through the same deterministic entrance clock.
- Glitch uses `1000 / 24 ms` timestamp slots. Its FNV-1a seed input is
  `cueId:floor(currentTimeMs / slotMs)`, so the result is independent of frame
  counters, wall-clock time, and rendering frame rate.
- Glitch moves the complete caption by at most `0.06 em`; it never moves
  individual glyphs or grapheme clusters. It has at most three fixed flicker
  windows and never goes below `0.35` opacity.
- Both effects honor the configured entrance duration, `0.5x`-`2x` speed,
  reduced-motion completion, and the 50% cue-duration cap.

## Canvas filter support and fallback

`CanvasRenderingContext2D.filter` support is feature-detected once and cached.
When supported, `paintFrame` sets `blur(...)` only inside the saved
caption-graphics block while blur is greater than zero. The source video is
already drawn, so text, outline, shadow, glow, background, and highlights are
blurred together while video pixels are never filtered. After completion no
filter support check or filter assignment is made.

When the runtime probe fails, blur-in becomes a plain fade with identical
duration in both preview and export; the inspector card visibly says
`Fade fallback`. This covers older Safari/WebKit and embedded/older browsers
without working Canvas 2D filter support. MDN classifies the property as
limited availability, and WebKit added it in Safari Technology Preview 194:

- <https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/filter>
- <https://developer.apple.com/documentation/safari-technology-preview-release-notes/stp-release-194>

The local Chromium Playwright run supported the filter and did not show the
fallback note.

## Determinism and parity

**PASS.** Unit coverage checks fixed progress points, exact completion,
reduced motion, duration capping, both speed extremes, 30/60 fps shared-time
sampling, cue-seed stability and separation, opacity/jitter limits, and no
filter assignment after completion.

The shared-renderer parity matrix covers all 19 effects at three times across
9:16, 1:1, and 16:9; Original, 1080p, and 720p output; Sinhala, English, and
mixed text; and Unicode, FM Abhaya, one 4u, and one Other legacy-font path.
The unsupported-filter path has a separate preview/export trace parity test.

## Cached-frame performance

Method: 400 cached `paintFrame` calls per row after warm-up, using a long
two-line Sinhala/mixed caption with outline, shadow, glow, and background.
Times are local Vitest p95 renderer-call times; `deltaMs` is relative to the
static `none` effect at the same speed. The supported-filter rows include the
filter feature probe once before sampling and the per-frame filter property
assignment; the unsupported rows measure the fade fallback. Negative deltas
are timer noise, not a claimed speed-up.

Machine: Windows 11 Home 10.0.26200; 13th Gen Intel Core i5-13420H; 15.7 GiB
RAM; Node 22.14.0. Browser verification used Playwright 1.63.0 with bundled
Chromium revision 1243.

| Effect/path | 0.5x p95 / delta ms | 1x p95 / delta ms | 2x p95 / delta ms |
|---|---:|---:|---:|
| blur-in, filter supported | 0.0618 / +0.0099 | 0.0209 / +0.0021 | 0.0129 / -0.0028 |
| blur-in, fade fallback | 0.0484 / -0.0035 | 0.0277 / +0.0089 | 0.0176 / +0.0019 |
| glitch | 0.0584 / +0.0065 | 0.0261 / +0.0073 | 0.0179 / +0.0022 |

The worst observed p95 was `0.0618 ms`; the largest positive baseline delta
was `0.0099 ms`. Every row passes the `13.3 ms` total and `1.7 ms`
incremental 60 fps budgets and therefore the `26.7 ms` total and `3.3 ms`
incremental 30 fps budgets. No effect was omitted.

## Verification

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS — 102 files passed, 6 opt-in files skipped; 1,169 tests
  passed, 53 skipped.
- `tests/editor-shell.spec.ts`, `tests/transitions.spec.ts`,
  `tests/export-options.spec.ts`, and `tests/export-proof.spec.ts`: PASS — 43/43.
- `npm run test:csp`: PASS — 1/1, zero production CSP violations.
- Export-options snapshots: unchanged.
- Live tests: not run.

## Snapshot review

The owner **APPROVED** the following refreshed files on 2026-10-25:

- `tests/editor-shell.spec.ts-snapshots/caption-transitions-inspector-light-win32.png`
- `tests/editor-shell.spec.ts-snapshots/caption-transitions-inspector-dark-win32.png`
