# Phase 3A.5 legacy input evidence

Date: 2026-10-23
Status: **DONE for automated scope; new light/dark visual baselines are PENDING owner approval.**

Feature commit: `0cdee5d` (`feat: add Unicode-safe legacy input flows`)

## Encoding boundary

- Caption documents, reducer history and Unicode SRT serialization contain
  Unicode caption text only. FMAbhaya key strings remain in transient typing,
  paste-preview and rendering data.
- Normal Unicode / English input remains the default. Legacy conversion starts
  only after the user selects `Legacy FM · FM Abhaya` or uses `Alt+Shift+F`.
- Plain ASCII paste is never committed automatically. Each non-whitespace token
  has a reversible FM/English classification and the user must confirm the
  Unicode preview. The known `Pkao` false-English fixture defaults to English
  and can be toggled explicitly.
- Clipboard HTML converts a run only after an exact normalized FMAbhaya catalog
  alias is found in that run's CSS `font-family` list. Unrecognized families
  use the same reviewable per-word guess flow as plain ASCII.
- Legacy SRT import requires an explicit `Legacy / FM Abhaya` source choice,
  previews the Unicode result, and records `fontId: fm-abhaya` plus mapping
  version 7 on imported cues. Unicode UTF-8 import retains its existing path.
  A legacy file with unresolved sequences shows its original source text and
  cannot be confirmed, preventing lossy key fragments from entering the
  document.

## Typing behavior

`lib/legacyFonts/input.ts` re-runs mapping-version-seven `fm2uni()` over the
transient buffer after each key, so the existing longest-match decoder handles
multi-key forms. The caption input exposes the active source layout and a live
Unicode preview. Backspace changes only the transient buffer. A valid buffer is
committed as one `updateCueText` command on whitespace delimiter, explicit
commit, mode switch or focus change. Unknown sequences remain visible with a
warning and cannot be committed until corrected or entered literally after
switching back to Unicode / English.

## Stage 1 limit correction

The 200-code-point / 100-grapheme limit does not reject a whole transcription
or SRT import. Every cue loads unchanged. Each over-limit cue gets an actionable
warning containing both measured counts, while other cues are unaffected.
Export is blocked before the exporter is invoked until the flagged cue is
shortened or split. Deliberate `updateCueText` and `mergeWithNext` operations
still reject an over-limit result without changing the document or history.

## Automated evidence

- `lib/legacyFonts/input.test.ts`: longest match, backspace, warning-blocked
  commit, caret insertion, exact alias detection, mixed HTML/plain-ASCII paste,
  reversible `Pkao` classification, and Unicode-only document/history/SRT.
- `components/editor/LegacyCaptionInput.test.tsx`: Unicode default, FM buffer
  and preview, explicit/delimiter/mode-switch/focus commits, unknown warnings,
  and paste confirmation.
- `components/editor/LegacyInputModeControl.test.tsx`: accessible selected
  source state, pointer operation and `Alt+Shift+F` keyboard path.
- `lib/captions/srt.test.ts` and `SrtImportControl.test.tsx`: explicit source
  selection, mapping metadata, Unicode preview, source preservation, and denial
  of unresolved legacy input.
- `commands.test.ts` and `textLimits.test.ts`: unchanged over-limit loads,
  per-cue flags, export block/unblock, and retained edit/merge rejection.
- Final offline run: typecheck PASS; lint PASS; Vitest **988 passed, 53 skipped**.
  Skips are opt-in live suites; no live test ran.
- `tests/legacy-input-visual.spec.ts`: **4 passed**, covering typing and paste
  previews in light and dark.

## Visual baselines pending owner approval

- `legacy-typing-light-win32.png`
- `legacy-typing-dark-win32.png`
- `legacy-paste-light-win32.png`
- `legacy-paste-dark-win32.png`

These are stored under
`tests/legacy-input-visual.spec.ts-snapshots/`. Approval has not been inferred.

## Remaining owner actions

- Review and approve or reject the four Stage 2 light/dark baselines above.
- Run the Phase 3A.4 benchmark probe on each supported physical mobile device,
  as already recorded in `phase3a_benchmarks.md`.
