# CaptionDeck Plan 2: redesign + new features

Status: Phases 0 to 4 done and committed. Phase 5 (Tigris storage) built and checked live; warning and auto delete still to prove before turning auto delete on. Plan 1 (audit fixes) is done in `1ae2cba`.

## Decisions already made

- Copy SinCap's UI **structure**. Keep our own name, logo and brand colours.
- Two editors on the same project: **Basic** (default) and **Advanced**. Remember the user's last choice.
- No paywall. Everything that is "Pro" in SinCap is on for the whole team.
- Videos and edits are stored on Tigris. A project not opened for **14 days** is deleted (video, edits, project).
- Out of scope: paywall screens, avatars, invoice maker, photo editor, parallax, caption translation.
- **Motion is part of the design**, not polish for later. Buttons, sidebar, menus, panels, dialogs and tab changes all animate, to SinCap's standard. See "Motion" below.

## Rules for every phase

1. New UI is built behind a `NEW_UI_ENABLED` flag. The current UI keeps working until the cutover in Phase 4.
2. Preview and export must render the same pixels. Any new visual feature goes into the shared renderer (`lib/renderer`), never into the preview only.
3. Existing projects must open and export identically.
4. A phase is finished when typecheck, lint, unit tests, e2e and the production build pass, **and** it has been clicked through in real Chrome.
5. Stop at the end of each phase for review before starting the next.

## Motion

Built once as shared tokens and primitives in Phase 1, then used by every screen. A phase with UI is not done until its motion is done.

- Buttons: hover and press feedback
- Sidebar and icon rail: animated open/close, sliding active indicator
- Sub-menu and tab changes: sliding selection, content fade
- Menus and popovers: scale and fade from the trigger, faster out than in
- Dialogs and drawers: fade + rise, slide for side drawers
- Segmented controls and toggles: sliding thumb
- Cards and galleries: hover lift, staggered entry
- `prefers-reduced-motion` turns movement off
- Only `transform` and `opacity` where possible, so it stays smooth while video plays

## Screens

### Projects

```
┌────────────┬──────────────────────────────────────────┐
│ CaptionDeck│  Projects                  + New project │
│            │  Search...                               │
│  Projects  │  All   In progress   Ready               │
│  Settings  │                                          │
│            │  ┌────────┐  ┌────────┐  ┌────────┐      │
│            │  │ thumb  │  │ thumb  │  │ thumb  │      │
│            │  │   1:17 │  │   0:42 │  │ 63%    │      │
│            │  ├────────┤  ├────────┤  ├────────┤      │
│            │  │ Name ⋯ │  │ Name ⋯ │  │ Name ⋯ │      │
│  ☀  ☾  ▢   │  └────────┘  └────────┘  └────────┘      │
└────────────┴──────────────────────────────────────────┘
```

### Basic editor

```
┌──────┬──────────────────────────────────┬─────────────────┐
│Style │ ←  Name  ✓ Saved   Advanced  Export               │
│      ├──────────────────────────────────┼─────────────────┤
│Custom│                                  │ Choose a style  │
│ize   │           ┌──────────┐           │ ┌─────┐ ┌─────┐ │
│      │           │          │           │ │     │ │     │ │
│Correc│           │  video   │           │ └─────┘ └─────┘ │
│t     │           │          │           │ ┌─────┐ ┌─────┐ │
│      │           └──────────┘           │ │     │ │     │ │
│Key   │                                  │ └─────┘ └─────┘ │
│      │   ▶  ━━━━●━━━━━━━  0:01 / 1:16   │                 │
│Export│                                  │    Customize →  │
└──────┴──────────────────────────────────┴─────────────────┘
```

### Advanced editor

```
┌────────────────────────────────────────────────────────────────┐
│ ←  Advanced Editor · Name         ✓ Saved  ↶ ↷  Basic   Export │
├────┬──────────┬────────────┬────────────────────┬──────────────┤
│ CC │ Captions │ Apply to   │                    │ Transform    │
│ ✨ │          │ All | This │     ┌────────┐     │              │
│ Aa │ All      │ | Selected │     │ video  │     │ Size         │
│ ◇  │ captions │            │     └────────┘     │ Position 3x3 │
│ 🎨 │ Sync     │  controls  │  « ⏮ ▶ ⏭ »  Focus  │ X / Y        │
│ ✥  │ Segment- │  for the   ├────────────────────┤ Rotation     │
│    │ ation    │  selected  │ VIDEO ▓▓▓▓▓▓▓▓▓▓▓▓ │ Transparency │
│ 💧 │          │  section   │ AUDIO ▂▅▇▃▆▂▅▇▃▆▂▅ │              │
│    │          │            │ TEXT  [01] [02]    │              │
└────┴──────────┴────────────┴────────────────────┴──────────────┘
 rail  sub-menu   controls     preview + timeline   properties
```

Advanced rail:

| Tab | Sections | Source |
|---|---|---|
| Captions | All captions, Sync, Segmentation | exists |
| Smart Styles | Styles, Big moments | new (Phase 8) |
| Caption style | Presets, Sinhala font, English font, Size & spacing, Format, Colours, Metallic, Outline & shadow, Background box | exists, Metallic is new |
| Animation | Highlight, Enter, Loop, Exit, Speed | exists, Loop and Exit are new |
| Colour grade | Looks, Adjust, Vignette | new |
| Position | Anchor, Fine position, Safe zone | exists |
| Key colour | Green, Blue, Custom, Transparent | new |

---

## Phase 0: groundwork

No visible changes. This is first because of one constraint: `save` and `duplicate` in the database accept `document_schema_version = 17` only. Every new caption feature needs new fields.

- [x] Design document **v18** once, covering all planned fields: caption rotation, caption opacity, loop/exit animation, metallic fill, colour grade, vignette, layers (`layers[]` + `cue.layerId`).
- [x] TS upgrade path 17 -> 18 in `lib/captions/document.ts`, with defaults that render identically to today.
- [x] One migration: save and duplicate accept 17 and 18. Include a rollback script.
- [x] Pull editor state and actions out of `EditorClient.tsx` (~1,800 lines) into hooks, so old UI, Basic and Advanced share one implementation.
- [x] Add the `NEW_UI_ENABLED` flag.

**Deploy order:** migration first, app second.
**Done when:** every existing test passes unmodified and golden-frame output is unchanged.

## Phase 1: design system + projects page

- [x] Tokens (surfaces, radii, spacing, type) in dark and light, with our brand colours.
- [x] Motion tokens (durations, easings) and animated primitives.
- [x] App shell with left sidebar.
- [x] Projects page: thumbnails, duration, search, status tabs, `⋯` menu (open, rename, duplicate, delete), transcription progress on the card.
- [x] "Generating captions" screen with steps: audio, upload, captions, word timing.

**Done when:** everything the current dashboard does works from the new one, in both themes and on mobile.

## Phase 2: Advanced editor

Existing features only, in the new structure.

- [x] Shared parts: icon rail, sub-menu, panel card, segmented control, swatch row, slider row, preview tile.
- [x] Rail + sub-menu + controls + preview + properties layout.
- [x] Captions tab: multi-line text editing, list, segmentation, sync slider on top of the existing range shift.
- [x] Caption style tab: preset gallery, visual font pickers (Unicode, legacy, imported), colours, outline/shadow/glow, background.
- [x] Animation tab: the 21 existing enter effects as a preview grid, active word and sweep.
- [x] Position tab + Transform panel with 3x3 anchor.
- [x] Standard and Focus view.
- [ ] Timeline restyle with video, audio and text tracks (existing timeline carried over as is; the video track needs the Phase 6 filmstrip).
- [x] Carry over: undo/redo, autosave + conflict panel, source reconnect, SRT import, legacy FM typing, font import, export + recovery, alignment banner.

**Done when:** a checklist of every control in the old editor is ticked off in the new one. Nothing gets lost in the move.

## Phase 3: Basic editor

- [x] Style: recommended presets + "All styles" gallery.
- [x] Customize: text colour, highlight colour, position, scale.
- [x] Correct: line-by-line text with per-line play.
- [x] Export: resolution, quality, subtitle files.
- [ ] (Key step is added in Phase 7, when the feature exists.)
- [x] Switch Basic <-> Advanced without losing edits. Remember the choice.

**Done when:** someone can go from a finished transcription to an exported MP4 without opening Advanced.

## Phase 4: cutover

The owner wants the old UI **kept**, so this phase turns the new UI on and leaves the old one reachable. Nothing is deleted.

- [x] The new UI is the default. `NEW_UI_ENABLED=false` brings the classic UI back, with no code change.
- [x] `npm run test:e2e` tests the new UI. `npm run test:e2e:classic` tests the classic UI with its original screenshots.
- [x] Production-build checks (enforced CSP and screenshots) for both: `playwright.production.config.ts` (new) and `playwright.production.classic.config.ts` (classic).
- [x] Specs that exist for both UIs share small helpers in `tests/helpers/ui.ts`. Specs that only describe the old layout are marked `test.skip(NEW_UI, "...")` with the reason.
- [x] New screenshot baselines for the new UI (`...-production-csp-new-...`, `...-production-csp-basic-...`, `export-options-*-new-*`).
- [ ] Port the layout-specific specs that are still classic-only: `editor-shell` (panel keyboard and screenshot checks), `editor-script-size`, `transitions`, `editor-captions-srt-order`, parts of `editor-layout`, and the classic Projects page flows in `projects.spec` and `project-deletion-candidates`.
- [ ] Fix what the team reports.
- [ ] Delete the old UI and the flag. **Not planned**: the owner wants the old code kept.

**Known, older than this phase:** 12 classic screenshots in `source-reconnect-visual` (the three states that show a video frame, light and dark, desktop and mobile) fail on this machine. They fail the same way on the code from before Plan 2 (identical pixel counts), so the baselines are stale, not the UI.

## Phase 5: Tigris storage

- [x] Private bucket. Server routes issue short-lived signed upload and playback links after an ownership check. Browser uploads directly. (`/api/projects/[id]/media`; the link only accepts the exact size and type it was signed for)
- [x] CSP: the bucket origins are allowed in `connect-src` and `img-src` (not `media-src`: playback uses a downloaded blob, so it is not needed).
- [x] Projects store the video key, size, name and date; `project_storage.last_opened_at` is reset whenever a project is opened. Migration `20261218100000` is applied to the database and verified.
- [x] Reopen on any device with the video already there (downloaded and attached like a picked file). Local reconnect stays first on a device that has the file.
- [x] Thumbnails come from the stored copy on other devices.
- [x] Daily cleanup job (`/api/internal/cleanup/projects`, Vercel Cron, needs `CRON_SECRET`). Never deletes a project with a running job. **Dry run by default**: it only reports until `PROJECT_AUTODELETE=on`.
- [x] Warning badge from day 11 (shown only when automatic deletion is on). Deletion at day 14 goes through the existing guarded project deletion.
- [x] Manual delete removes the object; duplicate copies it; a sweep removes orphans and abandoned uploads.
- [x] Existing projects start their 14 days on launch day (backfilled by the migration).
- [x] "Video stays on your device" copy updated.
- [ ] **Not yet verified**: `expire_inactive_project` against the real database (a rolled-back test was blocked). Do this before switching `PROJECT_AUTODELETE` on.
- [x] Live in Chrome against the real bucket: upload from the editor, reopen on a device with no local copy (restored automatically), thumbnail served from the bucket, duplicate copies the video and thumbnail, deleting either project removes only its own objects, bucket empty afterwards.
- [ ] **Not yet verified**: the day 11 warning and the day 14 auto delete with a shortened timer, and enforced (production) CSP with the bucket origins in a real browser. The development server only reports CSP, it does not enforce it.
- [ ] Set `S3_*` and `CRON_SECRET` in Vercel.

**Done when:** tested against the real bucket with a shortened timer: upload, reopen on a second browser, warning, auto delete, and no orphaned objects.
**Needs from owner:** a Tigris bucket and access keys, set as env vars. Done locally.

## Phase 6: quick wins

- [x] Apply to Selected (multi-select captions). Built in Phase 2 (Apply to: All / This one / Selected, with ticks).
- [x] Gold / Silver / Chrome fills. Three chips at the top of Colours. They use the existing gradient fill, so preview and export match with no renderer change (`lib/captions/metallicFills.ts`).
- [x] Download SRT, FM Abhaya SRT, TXT. The FM file is the exact inverse of the FM importer (windows-1252 bytes, round trip tested). Captions with English letters are listed in a note, because an FM file cannot tell English letters from Sinhala keystrokes.
- [x] Video filmstrip on the timeline. Frames are read with a hidden player (works for any playable video), drawn behind the waveform so the timeline layout does not move.
- [x] Caption rotation and transparency. Optional `rotationDeg` (-180 to 180, slider -90 to 90) and `opacity` (0.1 to 1) in the style, like the script size scales: absent means unchanged, not saved when at the default, kept when a template is applied, can be set for one caption. The renderer tilts the whole block about its centre and multiplies the transition opacity.
- [x] Copy / paste captions. Ctrl/Cmd+C and V (not while typing) plus Copy and Paste here buttons. Paste lands at the playhead, keeps style, word timing and the gaps between several captions, and moves to the nearest free stretch (or says there is no room). One undo step.
- [x] Strip filler words (with preview before applying). "Remove filler words" under the caption tools: choose kinds, untick captions, see before and after. Captions left empty are deleted and the preview says so. One undo step.
- [x] iPhone HEVC input where the browser can decode it, clear message where it can't. Accepted only when WebCodecs can decode it and a video element can play it.

**Checks:** typecheck, lint and unit tests pass. New-UI Playwright passes except 2 legacy-font specs (copy artifact, the isolated copy has no `Test` folder). The export dialog is 42 px taller because of the new button, so its 2 baselines were replaced. Live check in Chrome on the dev server: SRT import, filler preview and apply, filmstrip, copy and paste, Gold chip, rotation and opacity, FM button and its note. No console errors.
**Not verified:** export speed and playback on a 4-minute video (no such file on hand); HEVC with a real iPhone clip; the rotated and faded caption in an exported MP4 (preview and export share one renderer and the test checks the canvas calls).

## Phase 7: creator features

- [x] Singlish typing (`ayubowan` + space -> `ආයුබෝවන්`), in Basic and Advanced (third button next to Unicode and Legacy FM; Alt+Shift+S)
- [x] Loop and exit animations (Advanced, Animation tab: Loop and Exit sections; saved in the project, shown in preview and export)
- [x] Colour grade (looks, exposure, contrast, saturation, warmth) and vignette, burned into export (Advanced, Colour grade tab)
- [x] Key colour export: green, blue, custom, with optional sound
- [x] Transparent export as WebM with alpha (VP9 + Opus). The export dialog says not every editor reads the transparent part, so test in yours first.
- [x] Keyboard shortcuts page: see all, remap, reset (keyboard icon in the top bar, or press ?)

**Deviation:** key colour and transparent output are choices in the export dialog ("What to export"), not a rail tab. They are an output choice, not a setting of the project.

**Checks:** typecheck, lint and all unit tests pass. Playwright (isolated copy): new `export-captions-only` spec downloads a real green screen MP4 (green corner pixel, no audio), a custom colour MP4 with sound, a transparent WebM (VP9, corner alpha near 0) and a Black & white graded export (low colour spread, against 27 for Natural). Live check in Chrome: Singlish typing, shortcuts dialog, Loop and Colour grade panels, no console errors.
**Not verified:** whether the team's editors import the alpha WebM (needs a person with those editors); loop and exit motion seen in a played export; Safari and other browsers without canvas filter support skip the exposure, contrast and saturation part of the grade; export speed on a 4-minute video.

## Phase 8: the big ones

- [x] **Layers**: up to 5 caption layers; hide, rename, reorder, merge. Checks: typecheck, lint, 4116 unit tests; new-UI Playwright 212 passed (2 legacy-font copy artifacts); classic 257 passed (1 flake that passes alone, 1 copy artifact); live Chrome: two layers drawn at once. Not verified: an exported MP4 with two layers, long videos with many layers.
**Layers (built):**
- The base layer is the document's own `cues`, so every existing command, alignment run and subtitle download is unchanged. Extra layers are stored in the v18 `layers` list as `{ id, name, hidden, cues }`, in drawing order (first is at the back), up to 5 in all. No `layers` key means one plain layer, so old projects need no migration.
- A change to an extra layer's captions goes through one `onLayer` command that runs the ordinary reducer on that layer's captions. So each layer keeps its own no-overlap rule, and every change is one undo step. Layers may overlap each other in time.
- The editor works on one layer at a time. Like SinCap, each layer is a row in the timeline (front on top) with an eye, a name and a ⋯ menu (Rename, Delete layer with a confirm). `+ Layer`, `Flatten` and the `n/5 layers` count sit in the name column. A caption moves between layers by dragging it onto another row, with Alt+Shift+Up/Down, or from its right-click menu. All captions lists every layer's captions in time order, each with a badge showing the layer's name. In the new UI the row of caption buttons is gone (actions live on keys and the right-click menu), Safe Zone is gone, the advanced player has no seek bar, and its controls share the timeline toolbar row. Preview and export draw through one function, `renderCaptionsOf`, so a hidden layer cannot show in one and not the other. The renderer draws each layer's current caption, back to front, with the video drawn once.
- Merge all layers refuses when captions on different layers overlap in time. Deleting a layer deletes its captions after a confirm step, and undo brings them back.
- Not done: the timeline shows only the layer being edited, not one row per layer. SRT downloads, filler-word removal and alignment work on the layer being edited or the base layer, not across layers.

- [ ] **Smart Styles**: Gemini marks the important words and lines; a style pack renders them bigger or differently. Few / Some / Many. Always editable and undoable.

---

## Risks

| Risk | How we handle it |
|---|---|
| Losing a small existing feature in the redesign | Control-by-control checklist in Phase 2, old UI kept until Phase 4 |
| Autosave breaking on deploy | v18 migration ships before any app code that writes v18 |
| Preview and export drifting apart | Shared renderer only, golden-frame tests for each new effect |
| Auto delete removing something wanted | 3-day warning, opening resets the timer, timers start at launch for old projects |
| Editor performance with filmstrip, grade and layers | Measure export speed and playback on a 4-minute video at the end of Phases 6, 7 and 8 |

## Optional, after all phases: videos up to 45 minutes

Not scheduled. Today the limit is 4 minutes. Raising it touches more than one constant (`MAX_EDITOR_VIDEO_SECONDS`).

1. **Editor:** raise the limit and update the messages (`editorShellState.ts`, `sourceProbe.ts`, `EditorStateMessage.tsx`). Safe on its own. Check waveform detail (8,192 bar cap gives about 3 bars a second at 45 min).
2. **Export:** the MP4 is built in memory (`BufferTarget` in `mediabunnyExporter.ts`), which can crash the tab at 1 to 3 GB. Stream to a file on disk instead (Chrome and Edge only), with a clear message elsewhere.
3. **Transcription:** cut audio into pieces of about 4 minutes, transcribe each, join with time offsets (about 12 times the cost per run). Needs changes to the 16 MiB audio ceiling in the database, the 150 MB source limit, the 300 s function timeout and the Fly aligner limits (300 s, 50 MB, 35 min wait). Keep behind a setting until one real long video has been run.

Testing without a 45 minute file: synthetic long timelines with thousands of captions, chunk and stitch with fake transcripts, streaming export with a small memory limit. One real-length run by the owner at the end.
