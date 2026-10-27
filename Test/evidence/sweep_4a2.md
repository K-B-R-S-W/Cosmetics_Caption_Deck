# Stage 4a-2 per-cue highlight and sweep evidence

Date: 2026-10-25  
Feature commit: `32bcb9b`

## Status

Stage 4a-2 is **IMPLEMENTED and locally verified**. Caption highlight mode and
all active-word/sweep settings can now be overridden per cue. Stage 4b has not
started. The refreshed snapshots listed below are **APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo)**.

## Model and migration

- `PROJECT_DOCUMENT_VERSION` is `15`. `CaptionCue.highlightOverride` is an
  optional complete `CaptionHighlightSettings`, parallel to
  `transitionOverride`.
- Migration from v14 and every older supported version is strict and does not
  invent an override. A v14 render fixture remains identical after migration.
- `resolveCaptionHighlight(document, cue)` returns the cue override when one is
  present and otherwise returns the global object. `toRenderCaptions` resolves
  it once while building renderer input; `paintFrame` receives the resolved
  reference, so resolution adds no per-frame allocation.
- Global and per-cue settings use the same validator. Stored `featherEm` remains
  valid through `1 em`; the editor control intentionally exposes only `0..0.5
  em`. A stored larger value renders unchanged and displays at the slider's
  maximum until edited.

## Cue-operation policy

| Operation | Highlight override behavior |
|---|---|
| Split | Both resulting cues inherit independent clones of the source override. |
| Merge | The surviving first cue keeps its override, matching style and transition behavior. |
| Regroup | A generated cue inherits an independent clone from its first source cue. |
| Duplicate | The duplicate inherits an independent clone. |
| Delete / remove all | Removing a cue removes its override; undo restores the complete cue. |
| Re-transcription / SRT import | Replacement cues are loaded unchanged and any supplied override is cloned; normal newly generated/imported cues have none. |
| SRT export | Text/timing output remains Unicode-only and contains no style data, so overrides do not enter SRT. |
| Template/preset, all captions | Global highlight changes; cue overrides remain unless the explicit clear-overrides option is selected. |
| Template/preset, selected cue | Decision: style, highlight, and transition become full cue overrides in one undo step. Position and grouping remain project-wide and unchanged. No preset schema change was needed because the existing configuration already contains highlight data. |
| Copy/history/autosave | Cue snapshots carry the optional field through normal document cloning/serialization; no separate encoded or transient representation exists. |

`setCueHighlight` and `resetCueHighlight` are validated reducer commands.
Pointer updates sharing an `interactionId` coalesce into one history entry;
undo/redo restore exact data, and resetting a cue without an override is a true
no-op with no history entry.

## Inspector behavior

- Display now has keyboard-accessible Global / Selected cue scope. When there
  is no selection, Selected uses the effective Global scope and asks for a cue.
- Global scope reports the number of cue overrides. Selected scope states
  whether the cue inherits Global or owns an override and offers a dedicated
  reset.
- Every prior highlight control dispatches to the effective scope. The
  accessible `Approximate word timing` label uses the selected cue when present,
  its resolved mode, and its actual word timing source.
- Selected-caption template state comparison now includes highlight, so
  `Applied` / `Applied, customized` remains structurally correct through edits,
  undo, and redo.

## Renderer parity

**PASS.** No renderer or exporter code path changed. The document adapter feeds
each cue's resolved settings into the existing shared renderer. Automated trace
coverage includes:

- no-override/global fallback and override precedence;
- neighboring Sweep and Active-word cues immediately before and at their shared
  boundary;
- three cue times, 9:16 / 1:1 / 16:9, and Original / 1080p / 720p scales;
- Sinhala, English, and mixed text;
- Unicode plus FM Abhaya, one 4u font, and one Other legacy font.

The trace matrix normalizes canvas-gradient object identity and compares the
actual draw/clip data. Preview, scrubbed frames, and export all consume the same
`RenderCaption.highlight` value.

## Cached-frame performance

Method and machine are unchanged from `sweep_4a1.md`: 500 warmed cached-frame
draws per row using the deterministic mocked canvas and the worst-case two-line
styled caption. The final bounded full-suite run recorded these p95 values:

| Word point | Feather (em) | Active-word p95 (ms) | Sweep p95 (ms) | Delta (ms) |
|---|---:|---:|---:|---:|
| start | 0 | 0.1482 | 0.1541 | 0.0059 |
| start | 0.25 | 0.1482 | 0.0855 | 0 |
| middle | 0 | 0.0595 | 0.0808 | 0.0213 |
| middle | 0.25 | 0.0595 | 0.0919 | 0.0324 |
| end | 0 | 0.0678 | 0.0451 | 0 |
| end | 0.25 | 0.0678 | 0.0686 | 0.0008 |

Worst total p95 was `0.1541 ms`; worst non-negative delta was `0.0324 ms`.
Every row passes the 60 fps total/incremental gates (`13.3 ms` / `1.7 ms`) and
the 30 fps gates (`26.7 ms` / `3.3 ms`). This is within normal timer variance
of 4a-1 and shows no material regression.

## Verification

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- Full Vitest with bounded concurrency (`npx vitest run --reporter=dot
  --maxWorkers=4`): PASS — 106 files passed, 6 opt-in files skipped; 1,243
  tests passed, 53 skipped. No live tests ran.
- The default unbounded `npm test` run was also attempted. Product assertions
  passed, but existing font/transition performance files intermittently crossed
  their wall-clock test timeouts under 112 concurrent workers. They passed in
  the complete bounded run; no thresholds or unrelated tests were changed.
- `tests/editor-shell.spec.ts`: PASS — 37/37.
- `tests/transitions.spec.ts`: PASS — 2/2.
- `tests/export-options.spec.ts`: PASS — 4/4 serial rerun. Its two snapshots
  are unchanged.
- `tests/export-proof.spec.ts`: PASS — 2/2 serial rerun.
- `npm run test:csp`: PASS — 1/1, zero enforced-policy violations.

## Snapshot review

The following refreshed baselines are **APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo)**:

- `caption-display-inspector-light-win32.png`
- `caption-display-inspector-dark-win32.png`
- `caption-display-sweep-inspector-light-win32.png`
- `caption-display-sweep-inspector-dark-win32.png`
- `caption-templates-inspector-light-win32.png`
- `caption-templates-inspector-dark-win32.png`
- `caption-presets-inspector-light-win32.png`
- `caption-presets-inspector-dark-win32.png`

The Display images add the scope and inheritance/override status. Templates and
Presets changed only because their selected-caption and clear-overrides copy now
names highlight explicitly.
