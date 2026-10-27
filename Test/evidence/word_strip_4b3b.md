# Stage 4b-3b: word timing strip

Date: 2026-10-26  
Feature commit: `1163028`

## Scope and storage boundary

- The new `WordStrip` is mounted directly below the cue lane and shares the
  timeline's `pixelsPerMs` scale and horizontal scroll.
- It renders only the selected caption's Unicode words. With no selection it
  remains mounted and says, “Select a caption to edit its word timing.” This
  keeps the timeline height stable when selection changes.
- Stored caption words remain the only source of truth. Pointer previews are
  transient editor state; they do not change the document, undo history,
  autosave, export, database, or shared renderer inputs until the edit commits.
- No document field or document-version change was introduced. Preview and
  export continue through the same caption adapter and canvas renderer.

## Interactions and modifiers

- Drag a chip body to move the word.
- Drag a left or right handle to resize that edge.
- A handle shared by touching words moves both sides of the boundary. Hold
  **Shift** while dragging to change only the selected side.
- Hold **Alt** during a drag to disable snapping.
- Click or press **Enter** on a chip to select the word and seek to its start.
- Press **Escape** during a drag to discard its preview without a command.
- Every proposed pointer or keyboard change passes through `planWordEdit`.
  Blocked changes clear the preview, preserve stored timing, visibly mark the
  chip, and announce the planner's plain-language reason.
- Pointer moves are coalesced through one animation-frame callback. Pointer-up
  dispatches exactly one `setWordTiming` command and therefore one undo step.
- **Reset word timing** calls `resetCueWordTimes`; it is disabled with an
  explanatory reason while timing is already automatic and remains undoable
  after a manual edit.

## Snapping

The strip passes the existing `snapTimelineTime` function an 8 px threshold.
At the current timeline zoom that function converts the threshold to
milliseconds. Candidates are:

- the playhead;
- neighboring word edges;
- selected-caption start and end;
- video start and end; and
- waveform-derived speech edges supplied through `silenceEdgesMs`.

The speech-edge derivation uses entry amplitude `0.04`, exit amplitude `0.025`
and at least `300 ms` of silence, and is cached by peak-set identity. Snapping
draws a positioned line and announces a text label such as “Snapped to
playhead,” so the state is not conveyed by color alone.

The checked-in `sample.mp4` waveform produces only the outer boundaries
`[0, 18368]`; the browser test records that fact rather than claiming an
interior edge. Distinct interior speech-edge snapping is covered with fixed
synthetic peaks in `WordStrip.test.tsx` and `snapEdges.test.ts`.

## Keyboard and accessibility map

| Focus | Key | Result |
|---|---|---|
| Word chip | Left / Right | Move by 10 ms |
| Word chip | Shift+Left / Shift+Right | Move by 100 ms |
| Word chip | Enter | Seek to word start |
| Start/end handle | Left / Right | Resize or move a touching shared boundary by 10 ms |
| Start/end handle | Shift+Left / Shift+Right | Resize only the focused side by 100 ms |

Repeated keys during one focus session share an interaction id and coalesce
into one undo step. Chips use roving `tabindex` and expose word, start, and end
in their accessible names. Handles use `role="slider"` and expose exact seconds
and milliseconds through `aria-valuetext`. Successful edits and blocked plans
are announced in an `aria-live` region. The Timeline shortcuts dialog documents
the keyboard paths and the Shift/Alt pointer modifiers.

## Offset and speed

The strip edits stored word intervals, never their render-time mapped values.
When word offset or speed is active it displays: “Word offset or speed is
active; edits are saved before it is applied.” Faint ghost markers show the
effective mapped positions without changing or inverting stored timing.

## Test coverage

- Component tests cover layout, the 44 px usable-chip minimum, empty and zoom
  states, Unicode Sinhala/English labels, one-word captions, pointer move and
  both edge resizes, touching versus gapped boundaries, Shift single-side,
  Alt no-snap, planner rejection, Escape, reset, roving focus, slider values,
  speech/neighbor/playhead snapping, and offset/speed ghosts.
- Browser tests cover one-command pointer commits, cancellation, keyboard-only
  completion of move/resize/shared-boundary edits, interaction coalescing,
  undo/redo/reset, snapping, the real waveform edge report, ghost guidance,
  and light/dark captures.
- Existing command/renderer suites continue to cover first-edit freezing,
  regrouping while preserving manual intervals, active-word/sweep timing,
  and preview/export parity across aspect ratios and output resolutions.
- Existing cue move, resize, nudge, range selection, playhead, transition and
  export suites remain green.

## Performance

Local Windows test environment, 120 iterations, p95 from the full Vitest run:

| Measurement | p95 |
|---|---:|
| `planWordEdit`, 40 English words | 0.0081 ms |
| `planWordEdit`, long Sinhala words | 0.0050 ms |
| Coalesced preview preparation | 0.0078 ms |
| Plan + preview paint, 40 English words | 0.1695 ms |
| Plan + preview paint, long Sinhala words | 0.0622 ms |
| Strip render, no selection | 0.1938 ms |
| Strip render, 40 English words | 4.9084 ms |
| Strip render, long Sinhala words | 1.4068 ms |
| Cached frame paint, 40 English words | 0.0554 ms |
| Cached frame paint, long Sinhala words | 0.0460 ms |

All measured drag/paint paths remain below the 13.3 ms 60 fps frame budget.
With no selection, the fixed lane adds only its empty-state render and does not
change timeline zoom, scrolling, playback, or canvas-paint algorithms.

## Verification

- Precheck and final `tests/export-options.spec.ts`: **PASS, 4/4**. The fourth
  test is the golden MP4 resolution/quality matrix; all nine combinations ran.
- `npm run typecheck`: **PASS**.
- `npm run lint`: **PASS**.
- Full Vitest with `--maxWorkers=2 --disableConsoleIntercept`: **PASS** — 122
  files passed, 6 opt-in files skipped; 1,394 tests passed and 53 skipped.
- Editor shell plus transitions, one worker: **PASS, 52/52**.
- Export proof, one worker: **PASS, 2/2**.
- Production CSP gate: **PASS, 1/1**, zero violations.
- Production visual shell: **PASS, 18/18** after refreshing only the affected
  editor baselines.
- Live tests: not run, as required.

The export-options light/dark snapshots are unchanged.

## Visual evidence — APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo)

New:

- `word-timing-strip-light-win32.png`
- `word-timing-strip-dark-win32.png`

Refreshed for the taller timeline lane:

- `timeline-light-win32.png`, `timeline-dark-win32.png`
- `waveform-light-win32.png`, `waveform-dark-win32.png`
- `editor-empty-{light,dark}-{desktop,mobile}-production-csp-win32.png`
- `editor-loaded-{light,dark}-{desktop,mobile}-production-csp-win32.png`

No home, login, scrubber, export-options, inspector, or transition snapshot was
changed. All refreshed Stage 4b-3b images are **APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo)**.
