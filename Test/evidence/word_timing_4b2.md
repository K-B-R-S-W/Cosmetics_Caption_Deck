# Stage 4b-2 — word timing offset and speed

Status: **IMPLEMENTED AND LOCALLY VERIFIED; new light/dark snapshots APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo).**

Date: 2026-10-25  
Feature commit: `d659423`

## Model and migration

- Project document version 17 adds global `wordTiming { offsetMs, speed }`, defaulting to `{ 0, 1 }`, and optional per-cue `wordTimingOverride`.
- Offset is a finite integer from -500 through +500 ms. Speed is finite from 0.80x through 1.25x and is normalized to two decimal places.
- The strict v16-to-v17 migration supplies defaults and leaves cue text, cue timing, stored word timing, styles, highlights, positions, and transitions unchanged. The migration render-identity test passes.
- `resolveWordTiming(document, cue)` resolves a cue override before the global setting. Templates and presets do not contain or apply this setting.

## Render-time mapping

`mapWordTimes()` uses, for every word boundary:

`mapped = cueStart + (stored - cueStart) / speed + offset`

It rounds to milliseconds, clamps into the cue, keeps start at or before end, and prevents a word start from moving earlier than the previous mapped start. `{ offsetMs: 0, speed: 1 }` has an exact copy-only path with no floating-point drift. It reports words collapsed at either cue boundary; the inspector shows a non-blocking warning for words collapsed at the cue end.

Stored `TimedWord` values are never rewritten. The mapping is applied only by `toRenderCaptions()`. Repository search found no second document-to-`RenderWord` timing adapter. Both committed and range-preview caption arrays are memoized by document/preview identity in `EditorClient`, so mapping is not repeated in the renderer's per-frame paint loop. Active-word selection and sweep consume the mapped `RenderWord` values. Typewriter, word-by-word, and compact-emphasis reveals remain entrance-progress driven and unchanged. Reduced motion and cues without words retain their existing behavior.

## Override treatment

The word-timing override mirrors `highlightOverride`:

- transcription load and SRT import clone a supplied override;
- split and long-caption auto-split clone it onto every resulting cue;
- duplicate clones it onto the duplicate;
- merge keeps the first cue's override;
- regroup assigns each new group a clone of its first source cue's override;
- delete removes it with the cue;
- undo and redo restore the exact snapshot.

The global and selected-cue set/reset commands are undoable. An interaction id coalesces a slider drag into one history entry. Resetting a cue with no override is a no-op and creates no history entry.

## UI and accessibility

The Display inspector reuses its Global / Selected cue scope. It provides range and numeric controls for offset and speed, 10 ms and 0.01x steps, property resets, a whole-scope reset, an effective timing readout, override counts, end-collapse warning, and guidance when highlight mode is Off. Labels are associated with native keyboard-operable inputs. No inline styles or new CSP allowances were added.

## Parity and operation coverage

- Pure tests cover offset, speed, combined mapping, negative offset, both clamps, monotonic starts, zero-length and single words, exact identity, rounding, validation and normalization.
- Reducer tests cover global/cue set, reset/no-op reset, drag coalescing, undo/redo, rejection, every cue operation above, a range retime combined with per-cue highlight and word-timing overrides, and stored-word immutability.
- Renderer tests cover active-word selection and 0.5 sweep progress using mapped words in Unicode, FM Abhaya, one 4u font, and one Other legacy font.
- Preview/export draw traces match at three cue times, all three aspect ratios (9:16, 1:1, 16:9), and Original/1080p/720p-sized outputs for each of those font paths.
- The explicit slowdown case uses speed 0.8 and offset +200 ms.

## Performance

Environment: Microsoft Windows 11 Home; 13th Gen Intel Core i5-13420H; 15.7 GB RAM; Node 22.14.0; Vitest 5.0.3. Fixture: 500 captions, 2,000 provider-timed words, 120 samples after 20 warmups.

| 500-caption operation | Isolated p95 | Full-suite p95 | 16.7 ms target |
|---|---:|---:|---|
| `toRenderCaptions`, identity/default timing | 0.6567 ms | 0.7090 ms | PASS |
| `toRenderCaptions`, offset +200 ms and speed 0.8 | 0.6396 ms | 0.6792 ms | PASS |
| Slider command plus caption-array recompute | 0.6097 ms | 0.8510 ms | PASS |

The adjusted mapping did not regress the adapter relative to the inactive identity path in these runs. `canvasRenderer` was not changed, and mapped caption arrays remain memoized outside frame paint, so cached per-frame renderer work is unchanged.

## Verification

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- Full Vitest with `--maxWorkers=2`: PASS — 115 files passed, 6 opt-in files skipped; 1,340 tests passed, 53 skipped.
- `tests/editor-shell.spec.ts`, `tests/transitions.spec.ts`, `tests/export-options.spec.ts`, and `tests/export-proof.spec.ts`: PASS — 51/51 combined.
- Production CSP gate: PASS — 1/1, zero reported violations.
- No live tests were run.
- Export-options snapshots are unchanged.

## Visual review

APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo):

- `tests/editor-shell.spec.ts-snapshots/caption-word-timing-light-win32.png`
- `tests/editor-shell.spec.ts-snapshots/caption-word-timing-dark-win32.png`

These are the only new or changed snapshots in this stage.

## Boundary

Stage 4b-3 is not started. This stage changes no transcription, auth, SQL/schema, executor, gate, legacy mapping, exporter pipeline, preset/template, or font-loading code.
