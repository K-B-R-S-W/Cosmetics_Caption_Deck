# CaptionDeck Plan 2: redesign + new features

Status: Phases 0 to 3 done. Phase 4 (cutover) built, waiting for review. The old UI is kept, not deleted. Plan 1 (audit fixes) is done in `1ae2cba`.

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

- [ ] Private bucket. Server routes issue short-lived signed upload and playback URLs after an ownership check. Browser uploads directly.
- [ ] CSP: allow the Tigris origin in `connect-src`, `media-src`, `img-src`.
- [ ] Projects store `media_key`, size and `last_opened_at`. Opening a project resets the timer.
- [ ] Reopen on any device with the video already there. Local reconnect stays as the fallback.
- [ ] Thumbnails come from stored media.
- [ ] Daily cleanup job: warning badge from day 11, deletion at day 14 through the existing project deletion flow. Never delete a project with a running job.
- [ ] Manual delete removes the object. Duplicate copies it.
- [ ] Existing projects start their 14 days on launch day.
- [ ] Update the "video stays on your device" copy, which will no longer be true.

**Done when:** tested against the real bucket with a shortened timer: upload, reopen on a second browser, warning, auto delete, and no orphaned objects.
**Needs from owner:** a Tigris bucket and access keys, set as env vars.

## Phase 6: quick wins

- [ ] Apply to Selected (multi-select captions)
- [ ] Gold / Silver / Chrome fills
- [ ] Download SRT, FM Abhaya SRT, TXT
- [ ] Video filmstrip on the timeline
- [ ] Caption rotation and transparency
- [ ] Copy / paste captions
- [ ] Strip filler words (with preview before applying)
- [ ] iPhone HEVC input where the browser can decode it, clear message where it can't

## Phase 7: creator features

- [ ] Singlish typing (`ayubowan` + space -> `ආයුබෝවන්`), in Basic and Advanced
- [ ] Loop and exit animations
- [ ] Colour grade (looks, exposure, contrast, saturation, warmth) and vignette, burned into export
- [ ] Key colour export: green, blue, custom, with optional sound
- [ ] Transparent export as WebM with alpha. Verify which editors the team uses can import it, and say so in the export dialog.
- [ ] Keyboard shortcuts page: see all, remap, reset

## Phase 8: the big ones

- [ ] **Layers**: up to 5 caption layers; hide, rename, reorder, flatten. Touches timeline, renderer, export and alignment.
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
