# Stage 4b-1b — range timing

Status: **IMPLEMENTED AND LOCALLY VERIFIED; refreshed snapshots APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo).**

Date: 2026-10-25  
Feature commit: `9c51121`

## Selection model

- Range selection is editor UI state only. It is not saved in the caption document, undo history, autosave, presets, or exports; there is no document-version change.
- A range is always contiguous by current cue order and retains an anchor and focus cue.
- Shipped selection paths: Shift-click in the timeline, Shift-click in the caption list, Shift+Arrow from an active timeline range, **From this caption to the end**, **Between two captions**, **Clear range**, and Escape.
- The timeline and caption list show the whole range with a copper edge and a dashed non-color affordance. The panel announces cue count and total span.
- Deleting/replacing a source cue invalidates the range. Ordinary click, cue drag/resize, nudge, and existing keyboard behavior are unchanged while no range is active.
- Shift-drag across cues is deferred. Pointer drag already owns move/resize preview and commit state; adding a competing range gesture safely would broaden this stage's drag state machine. The required Shift-click, keyboard, and menu alternatives are present.

## Planning and command rules

`lib/captions/rangeTiming.ts` provides side-effect-free `planShift()` and `planStretch()` functions. Stretch uses one affine map from the old first-start/last-end interval to the requested anchors and rounds to milliseconds. Both planners preserve cue order and reject non-finite values, non-contiguous input, negative starts, ends after the video, cues below 300 ms, and collision with a cue outside the range. Rejections return typed codes and actionable boundaries and do not change cues.

`shiftCues`, `stretchCues`, and `resetCuesTiming` each commit exactly one history snapshot. The first successful range retime captures each cue's existing `originalTiming` without overwriting earlier provenance. Reset restores eligible cues, reports the restored and skipped counts, and is itself one undoable edit. Unit tests cover undo and redo, unchanged rejected documents, rounding, proportional interiors, reverse anchor selection, single-cue and whole-document ranges, and compress-then-stretch recovery within 1 ms.

## Word timing

- Approximate words are redistributed within each proposed cue using the established recalculation behavior.
- Provider/manual words receive the same shift or affine map as their cue, retain their timing-source label, and remain within the cue.
- Range reset applies the inverse affine map to provider/manual words and recalculates approximate words inside the restored cue bounds.

Known inconsistency: existing single-caption `moveCue` and `setCueTiming` leave provider/manual word times where they were, while the new range operations deliberately move or scale them. This stage does not change those existing commands. Recommendation: a later timing-provenance stage should record original provider/manual word intervals explicitly and then align single-caption retiming with the range behavior; original cue bounds alone cannot represent every possible manual-word edit losslessly.

## Preview and renderer boundary

The panel previews proposed cues in the timeline, shows original positions as faint ghosts, and sends preview captions through the existing shared `toRenderCaptions()` and `VideoStage` path. Parent preview updates are coalesced to one animation frame while numeric input changes. Cancel or Escape clears the proposed state. The committed caption adapter remains separate and is still the only input used by export, so preview cannot affect export or history.

## Performance

Environment: Windows 11 Home; 13th Gen Intel Core i5-13420H; 15.7 GB RAM; Node 22.14.0; Vitest 5.0.3; Playwright 1.63.0 with Chromium 153.0.8010.12. Fixture: 500 alternating Sinhala/English captions, 120 measured samples after 20 warmups. Values are local owner-machine measurements, not hosted-device evidence.

| Operation | Full-suite p95 | Isolated p95 | 16.7 ms target |
|---|---:|---:|---|
| `planShift` | 8.4374 ms | 7.5674 ms | PASS |
| `planStretch` | 8.2539 ms | 7.1658 ms | PASS |
| `shiftCues` command | 11.1763 ms | 9.7144 ms | PASS |
| `stretchCues` command | 11.2523 ms | 9.8713 ms | PASS |
| `resetCuesTiming` command | 0.1905 ms | 0.1549 ms | PASS |
| Numeric-input preview planning | 12.5002 ms | 10.9077 ms | PASS |

Timeline playback paint and ordinary cue drag use their previous code paths when no range is active. Range preview adds only the active-range ghost layout and a requestAnimationFrame-coalesced proposed-cue render; no shared renderer paint loop, waveform logic, or exporter code changed.

## Verification

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- Full Vitest with `--maxWorkers=2`: PASS — 111 files passed, 6 opt-in files skipped; 1,306 tests passed, 53 skipped.
- `tests/editor-shell.spec.ts`, `tests/transitions.spec.ts`, `tests/export-options.spec.ts`, and `tests/export-proof.spec.ts`: PASS — 51/51 combined.
- Production CSP gate: PASS — 1/1, zero reported violations.
- No live tests were run.
- Export-options snapshots are unchanged.

## Visual review

APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo):

- `tests/editor-shell.spec.ts-snapshots/range-timing-light-win32.png`
- `tests/editor-shell.spec.ts-snapshots/range-timing-dark-win32.png`
- `tests/editor-shell.spec.ts-snapshots/timeline-light-win32.png`
- `tests/editor-shell.spec.ts-snapshots/timeline-dark-win32.png`

The range snapshots are new. The timeline snapshots changed to include the range menu and the taller contained toolbar/viewport layout. No other snapshot changed.

## Boundary

Stage 4b-2 is not started. This stage changes no renderer behavior, exporter pipeline, transcription/auth/database/executor/gate code, presets, templates, font loading, or legacy mapping.
