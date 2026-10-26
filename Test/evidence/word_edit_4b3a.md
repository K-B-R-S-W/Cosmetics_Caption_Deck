# Stage 4b-3a: word timing editing engine

Date: 2026-10-26
Feature commit: `ec0936b`

## Scope and storage boundary

- The caption document remains Unicode and uses the existing `TimedWord.timingSource` field. No document field, document-version change, database change, renderer branch, or exporter change was introduced.
- This stage supplies the pure editing engine and commands only. The word strip UI remains deferred to Stage 4b-3b.
- Preview and export continue to consume the same stored word intervals through the existing shared renderer.

## Edit rules

`planWordEdit` supports moving a whole word, resizing either edge, and moving a boundary either as a linked boundary or on one side only. Inputs must be finite whole milliseconds. Results preserve word order and text, remain inside the cue, permit gaps, prohibit overlaps, and require each word to last at least 40 ms. The 40 ms minimum is approximately one frame at common 24/25 fps editorial rates while remaining usable for fast speech. Rejected plans return typed, actionable errors with the nearest valid timing guidance and do not mutate the input.

The first successful word edit freezes every word in that cue as `manual`, preserving all current times. This prevents later approximate redistribution from overlapping a hand-edited word. `resetCueWordTimes` redistributes the cue evenly as `approximate`; it creates one undo step only when manual timing exists.

`setWordTiming` creates one undoable step. Repeated updates with the same `interactionId`, cue and word coalesce into one history entry for a future pointer drag.

## Caption-edit consistency

Single-caption and range timing now use the same affine word-time mapping helper:

- approximate words are redistributed across the new cue bounds;
- provider and manual words shift or scale with the cue and are clamped inside it;
- move, nudge, resize, precise timing, range shift and range stretch therefore produce the same word mapping for the same transform;
- reset-to-original maps words back through the inverse affine transform (covered exactly, exceeding the required 1 ms tolerance).

For text edits, a manual cue with the same number of whitespace tokens keeps its word intervals and manual provenance while only changing word text. A token-count change resets that cue to approximate timing and emits: “Word timing for this caption was reset because its words changed.” Provider-word behavior is unchanged.

Splitting at an exact word boundary preserves manual word records. Merge concatenates them; duplicate clones and shifts them; delete/undo restores them exactly. All regroup modes preserve manual word intervals, provenance and intentional gaps.

Stage 4b-2 render-only word offset/speed remains layered on top of stored manual intervals without changing the stored times. The existing preview/export adapter parity test now exercises manual words.

## Re-transcription protection

Before a completed transcription result replaces captions, the editor counts cues containing manual words. A non-zero count opens the accessible confirmation: “N captions have hand-edited word timing. Re-transcribing replaces it.” Cancel discards the pending result and does not dispatch a document command; Replace follows the existing one-step load path. The shared modal supplies Escape/backdrop handling, focus containment and focus restoration. No dialog is shown when the count is zero.

## Waveform snap candidates

`deriveSpeechEdges` consumes the existing waveform min/max peaks and does no decoding. Constants are:

- speech-entry amplitude: `0.04`;
- speech-exit amplitude: `0.025` (hysteresis);
- minimum silence: `300 ms`.

It returns deterministic, sorted boundaries, handles empty, silent, clipped and very short input, and caches results by media identity using a `WeakMap`. A test passes these boundaries through the existing `snapTimelineTime(... silenceEdgesMs)` extension point; existing snapping behavior was not changed.

## Performance

Full Vitest run on the local Windows development machine, 120 iterations, p95:

| Measurement | p95 |
|---|---:|
| `planWordEdit`, selected cue in a 500-caption document | 0.0021 ms |
| `planWordEdit`, 40-word cue | 0.0059 ms |
| `setWordTiming`, 500-caption reducer state | 0.4784 ms |
| Move, 500-caption approximate-word baseline | 1.1573 ms |
| Move, 500-caption manual-word mapping | 0.6969 ms |
| Resize, 500-caption approximate-word baseline | 0.6997 ms |
| Resize, 500-caption manual-word mapping | 0.6165 ms |
| Snap-edge derivation, ten-minute peak set | 0.0626 ms |

The measured manual-word mapping paths added no cost over their approximate-word comparison paths in this run. Per-frame paint cost is unchanged because this stage did not modify the renderer or paint path; word planning and mapping happen only during commands.

## Verification

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- Full Vitest with `--maxWorkers=2 --disableConsoleIntercept`: PASS, 120 files passed, 6 opt-in files skipped; 1,377 tests passed and 53 skipped.
- `tests/editor-shell.spec.ts --workers=1`: PASS, 43/43.
- `tests/transitions.spec.ts`: PASS, 2/2.
- `tests/export-options.spec.ts`: PASS, 3/3, including all nine MP4 resolution/quality combinations.
- `tests/export-proof.spec.ts --workers=1`: PASS, 2/2.
- Production CSP gate: PASS, 1/1, zero reported violations.
- Live tests: not run, as required.

The initial combined four-worker Playwright invocation caused shared test-auth contention in three tests and export contention in one test. The affected editor and export-proof specs passed when rerun in their intended isolated single-worker environment; there was no product-code failure.

## Visual evidence

No CSS, renderer, inspector, timeline, export-options UI, or snapshot file changed. Existing editor, transition and export-options snapshots passed unchanged. There are no new snapshots pending owner approval for Stage 4b-3a.
