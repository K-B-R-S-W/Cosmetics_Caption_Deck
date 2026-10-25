# Stage 3C text-reveal and compact-emphasis transitions

Date: 2026-10-25

Status: **IMPLEMENTED and locally verified; refreshed snapshots are PENDING owner approval.**

## Effects and model

- `typewriter`: reveals Unicode grapheme clusters in reading order. A cluster is
  either completely drawn or hidden, so Sinhala conjuncts, ZWJ sequences, and
  combining marks are never split.
- `word-by-word`: reveals the existing layout words in reading order. Each word
  fades from 0 to 1 and rises by at most `0.16em`; wrapping is unchanged.
- `compact-emphasis`: CaptionDeck's own definition pending owner confirmation.
  It settles from scale `1.18` to `1` around the center while opacity rises to
  `1`. It does not alter letter spacing, wrapping, or line measurement.
- All effects use the existing deterministic entrance clock, speed range
  `0.5x`-`2x`, and the 50% cue-duration cap. Reduced motion returns the fully
  completed state.
- `ProjectDocument` is version 13. Migration from version 12 and every earlier
  supported version is strict and leaves existing transition data unchanged.

The renderer always computes the complete layout before applying reveal state.
Centered, left, and right alignment therefore remain fixed. The caption
background is drawn at its complete size from the first frame; only text,
outline, shadow, glow, active-word box, and fill are gated by reveal state.
At progress 1, each new effect takes the same completed draw path as `none`.

## FM and other legacy-font decision

FM-containing words reveal at **word granularity**, not grapheme granularity.
`lib/renderer/transitionStage3cReveal.test.ts` compares isolated-grapheme
conversion with whole conversion across all ten golden sentences plus
`ක්‍රියාත්මකව` and `පාර්ලිමේන්තුව`; at least one context-sensitive conversion
differs. This is expected because FM preparation can depend on neighboring
graphemes (for example conjunct/reph forms). Revealing the already prepared
word atomically guarantees that no partial FM key sequence is drawn. The same
rule is used by preview and export, and the Typewriter card states
`Legacy words reveal whole` when FM rendering is selected.

Unicode and Latin runs continue to reveal as grapheme clusters. A 100-timestamp
sweep over both Sinhala conjunct samples and a mixed line confirms monotonic,
whole-cluster prefixes with unchanged layout geometry.

## Verification and parity

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS — 104 files passed, 6 opt-in files skipped; 1,196 tests
  passed, 53 skipped.
- Renderer parity matrix: PASS for all transition effects at three times,
  9:16 / 1:1 / 16:9, Original / 1080p / 720p, Sinhala / English / mixed text,
  and Unicode / FM Abhaya / representative 4u / representative Other legacy
  font paths.
- Completion parity: PASS for all three new effects; completed fill/stroke
  operations and placement equal the no-transition frame.
- Revealed gradient, glow, outline, and active-word highlight combination:
  PASS.
- `tests/editor-shell.spec.ts`: PASS — 35/35.
- `tests/transitions.spec.ts`: PASS — 2/2.
- `tests/export-options.spec.ts`: PASS — 4/4. Existing export-options snapshots
  are unchanged.
- `tests/export-proof.spec.ts`: PASS — 2/2 when run without the concurrent
  export-options workload. The combined run's export-proof download wait timed
  out under resource contention; the isolated rerun completed successfully.
- `npm run test:csp`: PASS — 1/1, zero production CSP violations.
- Live tests: not run.

## Cached-frame performance

Measured by `lib/renderer/transitionPerformance3c.test.ts` on Windows 11 Home
10.0.26200, 13th Gen Intel Core i5-13420H, 15.7 GiB RAM, Node 22.14.0. The
benchmark uses the cached shared renderer with a deterministic mock canvas and
the long two-line Sinhala caption configured with outline, shadow, glow, and
background. Negative deltas are timer noise, not claimed speed-ups.

| Effect | Speed | p95 ms | Delta from `none` ms |
|---|---:|---:|---:|
| Typewriter | 0.5x | 0.0442 | -0.0001 |
| Word by word | 0.5x | 0.0311 | -0.0132 |
| Compact emphasis | 0.5x | 0.0447 | +0.0004 |
| Typewriter | 1x | 0.0207 | -0.0074 |
| Word by word | 1x | 0.0226 | -0.0055 |
| Compact emphasis | 1x | 0.0484 | +0.0203 |
| Typewriter | 2x | 0.0187 | +0.0022 |
| Word by word | 2x | 0.0178 | +0.0013 |
| Compact emphasis | 2x | 0.0202 | +0.0037 |

Worst p95: `0.0484 ms`. Largest positive delta: `0.0203 ms`. Every row is
within the 60 fps limits (`13.3 ms` total, `1.7 ms` added) and therefore also
within the 30 fps limits (`26.7 ms` total, `3.3 ms` added). No effect was
silently omitted.

## Snapshot review

The following refreshed files are **PENDING owner approval**:

- `tests/editor-shell.spec.ts-snapshots/caption-transitions-inspector-light-win32.png`
- `tests/editor-shell.spec.ts-snapshots/caption-transitions-inspector-dark-win32.png`

## Next-stage recommendation

Exit effects should stay deferred. They do not fit the entrance-only model
cleanly: they require an exit window, overlap rules at cue boundaries, and an
explicit guarantee that short cues remain legible when entrance and exit
durations compete. Those semantics should be designed before adding effect IDs.
