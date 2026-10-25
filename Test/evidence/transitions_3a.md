# Stage 3A transition effects

Date: 2026-10-25
Feature commit: `d1e6c4c`

## Result

Stage 3A is implemented and locally verified. Preview and MP4 export continue to
use the same `paintFrame` renderer. The refreshed light and dark Transitions
inspector snapshots are **PENDING owner approval**.

## Effects and constants

The existing `none`, `soft-rise`, `fade`, `pop`, and `slide-up` effects retain
their prior formulas. The new deterministic effects are `slide-down`,
`glide-left`, `glide-right`, `soft-zoom`, `zoom-in`, `zoom-out`, `spring-pop`,
`float-in`, `bounce`, `drop-and-settle`, `flash`, and `swing`.

`TRANSITION_CONSTANTS` records the implementation values:

- offsets: slide down `-0.8 em`, glide `1.1 em`, float `-0.28/+0.30 em`, drop
  `-1.1 em`, bounce `0.72 em`;
- overshoot: drop `0.16 em`, bounce `0.18 em`, spring scale `0.14`;
- starting scale: soft zoom `0.94`, zoom in `0.72`, zoom out `1.28`, spring
  pop `0.70`;
- swing: `pi/36` radians about the top-center pivot;
- flash: no more than three pulses and never below `0.35` opacity.

Every effect is a pure function of cue start, current time, cue duration, and
transition settings. Reduced motion returns the completed state. Effective
duration honors speed and is capped at 50% of cue duration, leaving the latter
half static and legible.

## Document migration and renderer

- `PROJECT_DOCUMENT_VERSION` is 11. Migration from v10 is identity-preserving
  for global transitions and per-cue transition overrides; older versions
  continue through the same strict migration path.
- Transition progress now includes `rotationRad` and a center/top-center pivot.
- The existing caption-only transform block applies translation, rotation, and
  scale to the complete caption graphics. Source video frames are not
  transformed and no second renderer, offscreen canvas, or filter was added.
- Tests cover v10-to-v11 migration, validation, structural equality,
  global/per-cue undo and reset, reduced motion, cue-duration capping, speed,
  deterministic fixed-time progress, exact completion, and keyboard operation.

## Preview/export parity

**PASS.** `lib/renderer/transitionStage3aParity.test.ts` covers all 17 effects
at three times across 9:16, 1:1, and 16:9; Original, 1080p, and 720p output;
Sinhala, English, and mixed text; and Unicode, FM Abhaya, one 4u, and one Other
legacy font path. The full Vitest run passed this parity matrix. The existing
MP4 export proof and the nine-combination resolution/quality export test also
passed. Export-options snapshots were unchanged.

## Cached-frame performance

Method: 400 cached `paintFrame` samples per row after one warm-up render, using
the long two-line Sinhala/mixed caption with outline, shadow, glow, and a box.
Times are local Vitest p95 renderer-call times. `deltaMs` is against the static
`none` transition at the same speed. Negative deltas are timer noise, not a
claimed speed-up.

Machine: Windows 11 Home 10.0.26200; 13th Gen Intel Core i5-13420H; 15.7 GiB
RAM; Node 22.14.0. Browser verification used Playwright 1.63.0 / bundled
Chromium revision 1243.

| Effect | 0.5x p95 / delta ms | 1x p95 / delta ms | 2x p95 / delta ms |
|---|---:|---:|---:|
| slide-down | 0.1057 / -0.0767 | 0.0256 / +0.0030 | 0.0377 / +0.0160 |
| glide-left | 0.0635 / -0.1189 | 0.0320 / +0.0094 | 0.0311 / +0.0094 |
| glide-right | 0.0506 / -0.1318 | 0.0273 / +0.0047 | 0.0644 / +0.0427 |
| soft-zoom | 0.0586 / -0.1238 | 0.0388 / +0.0162 | 0.0356 / +0.0139 |
| zoom-in | 0.0336 / -0.1488 | 0.0231 / +0.0005 | 0.0331 / +0.0114 |
| zoom-out | 0.0318 / -0.1506 | 0.0338 / +0.0112 | 0.0293 / +0.0076 |
| spring-pop | 0.0302 / -0.1522 | 0.0413 / +0.0187 | 0.0316 / +0.0099 |
| float-in | 0.0406 / -0.1418 | 0.0187 / -0.0039 | 0.0291 / +0.0074 |
| bounce | 0.0243 / -0.1581 | 0.0191 / -0.0035 | 0.0246 / +0.0029 |
| drop-and-settle | 0.0294 / -0.1530 | 0.0316 / +0.0090 | 0.0182 / -0.0035 |
| flash | 0.0291 / -0.1533 | 0.0189 / -0.0037 | 0.0217 / 0.0000 |
| swing | 0.0257 / -0.1567 | 0.0209 / -0.0017 | 0.0311 / +0.0094 |

The worst observed new-effect p95 was `0.1057 ms`; the largest positive
increment was `0.0427 ms`. All rows pass the `13.3 ms` total 60 fps budget and
the `1.7 ms` incremental 60 fps budget, and therefore also pass the `26.7 ms`
total and `3.3 ms` incremental 30 fps budgets. No effect exceeded a frame
budget or showed a material regression against the static transition baseline.

## Verification

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS — 101 files passed, 6 opt-in files skipped; 1,152 tests
  passed, 53 skipped.
- `tests/editor-shell.spec.ts`, `tests/transitions.spec.ts`,
  `tests/export-options.spec.ts`, and `tests/export-proof.spec.ts`: PASS — 43/43.
- `npm run test:csp`: PASS — 1/1, zero production CSP violations.
- Live tests were not run.

## Snapshot review

The following refreshed files are **PENDING owner approval**:

- `tests/editor-shell.spec.ts-snapshots/caption-transitions-inspector-light-win32.png`
- `tests/editor-shell.spec.ts-snapshots/caption-transitions-inspector-dark-win32.png`

No export-options snapshot changed.
