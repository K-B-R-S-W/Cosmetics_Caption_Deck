# Stage 4b-1a — precise single-caption timing and long-caption helper

Status: **IMPLEMENTED AND LOCALLY VERIFIED; refreshed timeline snapshots APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo).**

Date: 2026-10-25  
Feature commit: `0ea2ab9`

## Model and migration

- `PROJECT_DOCUMENT_VERSION` is 16.
- A cue may carry `originalTiming: { startMs, endMs }`. The first successful manual `moveCue`, `nudgeCue`, `resizeCue`, or `setCueTiming` captures the cue timing before the edit. Later manual retimes do not replace it.
- `resetCueTiming` restores that pair as one undoable command. The pair remains recorded, but Reset is disabled while the cue already matches it.
- The v15-to-v16 migration is an identity migration for cue/render data. The migration test proves `toRenderCaptions()` is unchanged.
- Undo and redo restore `originalTiming` exactly as part of each document snapshot.

### Cue-operation rule

| Operation | `originalTiming` rule |
|---|---|
| Move, nudge, resize, precise set | Capture before the first successful manual retime; never overwrite it |
| Reset | Restore the recorded pair; retain the record and disable Reset while already restored |
| Transcription and SRT import | Do not create the field |
| Split | Clear it on both resulting cues because cue meaning changed |
| Merge with next | Clear it on the merged cue |
| Duplicate | Clear it on the duplicate; the source is unchanged |
| Regroup | Clear it on every regrouped cue |
| Auto-split long caption | Clear it on every resulting cue |

## Timing validation and word behavior

`setCueTiming` reuses the existing `validateDocument()` invariants: finite values, start at or after zero, end after start, the existing 300 ms minimum, end within the loaded video, and no cue overlap. Rejection returns the existing typed code with safe plain-language UI text and commits no partial edit.

Approximate words use the existing `recalculateApproximateWords()` behavior and are redistributed inside the changed cue. Matching provider/manual words retain their timestamps; an edit is rejected if that would put a word outside the changed cue. Drag and nudge dispatch paths and keyboard shortcuts are unchanged.

The timing fields accept decimal seconds (`12.345`), `m:ss.mmm`, surrounding spaces, and a comma decimal separator. Enter or blur commits once; Escape restores the displayed values; Up/Down changes the draft by the existing 30 ms nudge step.

## Long-caption helper

- The warning reports grapheme clusters as user-facing characters. The 115-emoji test proves this does not use UTF-16 length.
- Auto-split is available only as an explicit action with a preview of text and time ranges before applying.
- It verifies caption tokens and timed words agree, rejects a single word over the limit, chooses balanced word-boundary groups, preserves exact source text when the proposed pieces are concatenated, and takes each piece's bounds from its first and last timed words.
- Pieces remain monotonic and inside the original cue. Applying all pieces is one reducer command and one undo step.
- Existing cue style, highlight, transition, position, source, and legacy-import metadata are copied to every piece. As with the existing split operation, word intervals are recalculated as approximate inside each new piece.
- Typing and merge limits are unchanged; they still reject deliberate edits that exceed 200 Unicode code points or 100 grapheme clusters. Imported/transcribed over-limit text remains intact and export stays blocked until it is fixed.

## Performance

Environment: Windows 11 Home, 13th Gen Intel Core i5-13420H, Node 22.14.0, Vitest 5.0.3, 500-caption document, 100 samples per command.

| Run | `setCueTiming` p95 | `resetCueTiming` p95 | Auto-split p95 |
|---|---:|---:|---:|
| Full offline suite | 0.5471 ms | 0.5038 ms | 12.9521 ms |
| Isolated confirmation | 0.4675 ms | 0.2518 ms | 7.1794 ms |

Timeline drag preview and caption paint cost are unchanged: no renderer, paint loop, waveform, or pointer-preview code changed. Timing provenance and auto-split work run only when a reducer command commits.

## Verification

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- Full Vitest with `--maxWorkers=4`: PASS — 108 files passed, 6 opt-in files skipped; 1,274 tests passed, 53 skipped.
- `tests/editor-shell.spec.ts`: PASS — 39/39.
- `tests/transitions.spec.ts`, `tests/export-options.spec.ts`, `tests/export-proof.spec.ts`: PASS — 8/8 combined.
- Production CSP gate: PASS — 1/1, zero reported violations.
- No live tests were run.
- Export-options snapshots are unchanged.

## Visual review

APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo):

- `tests/editor-shell.spec.ts-snapshots/timeline-light-win32.png`
- `tests/editor-shell.spec.ts-snapshots/timeline-dark-win32.png`

These are the only changed snapshots.

## Boundary

Range selection, multi-caption shift/stretch (Stage 4b-1b), and Stage 4b-2 are not implemented here.
