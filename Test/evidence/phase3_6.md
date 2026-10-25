# Phase 3.6 evidence

## Stage 1: timeline and per-caption position

Status: **DONE; owner visual approval recorded 2026-10-24**.

Feature commit: `7551d65`.

### Implemented

- The timeline ruler is a pointer-draggable, keyboard-operable seek slider. Its
  time calculation includes the timeline zoom and horizontal scroll offset.
- Wheel and trackpad zoom use the existing document zoom state, remain within
  the existing minimum and maximum, and preserve the time under the pointer.
  Shift-wheel and horizontal wheel input pan. Wheel input is ignored during a
  cue drag or resize and counts as manual scrolling for auto-follow behavior.
- Project document version 8 adds optional per-cue position overrides. The
  migration accepts every prior version (1-7), and a cue without an override
  continues to resolve to the global position.
- The Position inspector and video-stage drag support Global and Selected cue
  scope. Selected overrides reset to global; global reset remains available.
- Template and preset application preserves position overrides unless the
  explicitly labeled clear-overrides option is selected.
- `toRenderCaptions()` resolves each cue's position, so preview and MP4 export
  consume the same placement. Clamp, snap, and safe-zone warnings therefore
  use the resolved active-cue position.
- Undo and redo buttons and the shortcuts dialog disclose Ctrl/Cmd+Z,
  Ctrl+Y, and Ctrl/Cmd+Shift+Z without changing native text-field undo.

### Automated verification (2026-10-24)

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS, 1,011 passed and 53 opt-in tests skipped.
- Targeted Playwright Stage 1 run: PASS, 7 passed. It covers the two Position
  inspector baselines, selected-cue position scope, ruler seek, pointer-anchored
  wheel zoom, Shift-wheel pan, zoom buttons, waveform redraw scale, video-stage
  selected-cue drag, and the affected Templates/Presets inspector baselines.
- Before Stage 2, three consecutive full editor-shell runs reproduced the same
  SRT test failure (27 passed, 1 failed per run). The page's accessibility tree
  showed that the 18.4-second fixture, waveform, and caption controls were
  ready; the failure was a stale test locator for the pre-legacy-import button
  and file-input names, not a fixture-readiness timeout.
- Test-only commit `964fd7b` aligned the test with the explicit Unicode source
  choice and current `Import SRT` / `Choose SRT file` names. Three consecutive
  full reruns then passed 28 of 28 tests each (84 of 84 total), so the failure
  did not recur.

### Snapshot approval

The owner approved the following regenerated baselines on **2026-10-24**:

- `caption-position-inspector-light-win32.png`
- `caption-position-inspector-dark-win32.png`
- `caption-templates-inspector-light-win32.png`
- `caption-templates-inspector-dark-win32.png`
- `caption-presets-inspector-light-win32.png`
- `caption-presets-inspector-dark-win32.png`

The Templates and Presets images changed only because the explicit clear option
now says that position overrides are included. Timeline and waveform baselines
did not change.

## Stage 2A: expanded Unicode template catalog

Status: **DONE; inspector and expanded readability snapshots APPROVED (owner, 2026-10-24)**.

Feature commit: `991d129`.

### Implemented

- Twelve proposed-color, Unicode-only templates extend the original six:
  Soft Shadow, Bold Impact, Classic Subtitle, News Strip, Beauty Pastel,
  Highlighter, Karaoke Pop, Minimal Lower Third, Big Centered Emphasis, Mono
  Dark Box, Sunrise Gold, and Spoken Teal.
- Every template defines style, highlight, position, grouping, and transition,
  uses only bundled Inter/Noto Sans Sinhala rendering, and passes the strict
  preset validator. The complete 18-item catalog remains deeply immutable.
- The inspector grid has a bounded, token-styled scroll area. A browser test
  verifies all 18 cards exist and the final card can be scrolled into view.
- Shared-renderer preview/export parity covers every template at 9:16, 1:1,
  and 16:9 with Sinhala, English, and mixed text at three cue times.
- The development readability gallery renders all 18 templates over bright,
  dark, skin-tone, and product-shelf frames. Its canvases now invalidate and
  repaint after the bundled Unicode fonts become ready, preventing cached
  fallback-font measurements from making snapshots timing-dependent.

### Automated verification (2026-10-24)

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS, 1,023 passed and 53 opt-in tests skipped.
- Targeted Playwright Stage 2 run: PASS, 5 passed. It covers both-theme
  Templates inspector baselines, both-theme all-template readability
  galleries, and scrolling through the complete 18-template catalog.

### Snapshot approval

The owner approved these regenerated inspector baselines on 2026-10-24:

- `caption-templates-inspector-light-win32.png`
- `caption-templates-inspector-dark-win32.png`

The owner approved the following expanded readability baselines on 2026-10-24:

- `caption-template-readability-light-win32.png`
- `caption-template-readability-dark-win32.png`

The readability baselines include the original six and all twelve new
templates on each of the four representative frame types. Their approval was
reconfirmed through the Stage 2C review below.

## Stage 2B: style engine upgrades

Status: **DONE; refreshed visual baselines APPROVED (owner, 2026-10-24)**.

Feature commit: `aa760b1`.

### Implemented

- Caption document version 9 and style-preset version 3 add a solid or
  line-box linear-gradient fill with two or three stops and a 0-360 degree
  angle, optional per-script colors, an optional first-word accent, glow, and
  named shadow presets whose numeric values remain editable. Strict migrations
  cover document versions 1-8 and preset versions 0-2. Version-8 word grouping
  is preserved.
- Global and selected-cue style patches use the reducer, remain undoable, and
  coalesce a slider pointer interaction into one history step. Nested gradient
  and glow overrides resolve without mutating the global style.
- The shared preview/export renderer spans gradients across each line, draws
  glow behind the fill, keeps outline/shadow/background unchanged, and applies
  active-word text or box colors over gradients. Unicode and FM Abhaya paths
  share the same implementation. First-word and per-script colors are applied
  at prepared-run boundaries without splitting graphemes.
- The existing Top, Center and Bottom buttons beside X/Y positioning were
  retained and remain covered by `PositionInspector.test.tsx`; no duplicate
  position controls were added.
- Each of the 18 immutable templates now contains seven named color roles and
  six immutable color variants. The Templates inspector can apply a variant,
  edit a role, or reset to the template's original roles. Recoloring changes
  only style/highlight colors as one undoable step; timing, layout, grouping,
  transitions, and per-cue overrides remain unchanged.
- A development-only real-browser benchmark measures the existing 200-code-
  point, 100-grapheme, 50-run, two-line worst-case caption on a 1920x1080
  canvas. It is not part of production routing.

### Automated verification and measured cost (2026-10-24)

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS, 1,043 passed and 53 opt-in tests skipped.
- Shared-renderer parity covers Unicode and FM Abhaya at 9:16, 1:1 and 16:9,
  with Sinhala, English and mixed text at three cue times.
- Targeted inspector visual run: PASS, 2 passed (light and dark).
- Browser benchmark: PASS in Headless Chrome 153 on Windows, 12 logical CPUs,
  16 GiB reported device memory. Baseline cached draw p50/p95/max was
  0.1/0.2/0.3 ms. Gradient-plus-glow cached draw p50/p95/max was
  0.2/0.4/345.5 ms. Incremental glow cost p50/p95/max was
  0.1/0.3/345.4 ms. The isolated maximum spikes occurred twice and are
  reported rather than hidden; the existing p95 gates passed: incremental
  cost <= 1.7 ms and total canvas work <= 13.3 ms at the 60 fps budget (and
  therefore the 30 fps gates also pass).

### Snapshot approval

The owner approved the following regenerated baselines on 2026-10-24:

- `caption-templates-inspector-light-win32.png`
- `caption-templates-inspector-dark-win32.png`
- `caption-styles-inspector-light-win32.png`
- `caption-styles-inspector-dark-win32.png`

### Styles inspector layout follow-up

Status: **DONE; grouped layout and refreshed visual baselines APPROVED (owner, 2026-10-24)**.

Feature commit: `2dbafac`.

- The existing Styles controls are arranged in six token-styled, accessible
  collapsible cards: Text, Fill and color, Outline, Shadow, Glow, and
  Background. The Global/Selected scope and live preview remain above them.
- Text and Fill and color start open. The other cards start open only when
  their resolved values differ from the default style; their local open state
  is not written to the caption document.
- Each heading is a native button with `aria-expanded` and `aria-controls`.
  Browser coverage verifies Enter-key collapse/expand behavior.
- Background mode remains reachable when the card is open. With mode None,
  color, opacity, padding, and radius remain visible but disabled alongside an
  explanatory helper; Box and Pill enable them without changing their labels.
- Existing control labels and dispatch behavior are unchanged. The Display
  inspector was intentionally left alone because it already separates the
  highlight mode and named swatches into fieldsets and does not have the same
  long flat-list problem.
- `npm run typecheck` and `npm run lint`: PASS. `npm test`: PASS, 1,046 passed
  and 53 opt-in tests skipped. Targeted Playwright: PASS, three checks (one
  keyboard/background behavior test and two theme snapshots).

The owner approved the grouped Styles inspector layout and the refreshed
`caption-styles-inspector-light-win32.png` and
`caption-styles-inspector-dark-win32.png` baselines on 2026-10-24.

## Stage 2C: advanced templates built on the style engine

Status: **DONE; refreshed visual baselines APPROVED (owner, 2026-10-24)**.

Feature commit: `9899265`.

- Twelve original Unicode-only templates extend the frozen catalog from 18 to
  30: CaptionDeck Radiant Gold, Silver Edge, Ember Block, Cyan Halo, Lime
  Pulse, Clean Bold, Soft Editorial, Mint Aura, Crimson Spark, Midnight Neon,
  Cream Classic, and Sunlit Marker.
- Every Stage 2C entry defines a linear gradient, non-zero glow, first-word
  accent, active-word block, position, grouping, transition, and six immutable
  color variants. Their footage colors remain labeled `Proposed colors`.
- Applying a Stage 2C template uses the existing one-step template command.
  The grouped Styles inspector resolves its Text, Fill and color, Outline,
  Shadow, Glow, and Background values; component coverage checks the complete
  Midnight Neon configuration through those sections.
- Template cards animate the sample words by advancing timestamps through the
  shared `paintFrame` renderer, loop after a 900 ms pause, and render a stable
  frame when `prefers-reduced-motion: reduce` is active. No separate card
  drawing path was added.
- Shared-renderer preview/export parity covers all 30 templates at 9:16, 1:1,
  and 16:9 with Sinhala, English, and mixed text at three cue times. The
  readability gallery covers all templates over bright, dark, skin-tone, and
  product-shelf frames.
- `npm run typecheck` and `npm run lint`: PASS. `npm test`: PASS, 1,061 passed
  and 53 opt-in tests skipped. Targeted Playwright: PASS, five checks (two
  Templates inspector snapshots, catalog count/scroll, and two readability
  galleries).

### Snapshot approval

The owner approved the following refreshed baselines on 2026-10-24, subject to
the Soft Editorial adjustment completed in commit `4a78400`:

- `caption-templates-inspector-light-win32.png`
- `caption-templates-inspector-dark-win32.png`
- `caption-template-readability-light-win32.png`
- `caption-template-readability-dark-win32.png`

- Soft Editorial's outline increased from 0.11 em to 0.16 em without changing
  its colors or soft treatment. All six variants retain that width, and shared
  renderer parity still passes.
- Only the Soft Editorial rows changed in the two readability baselines; the
  Templates inspector baselines did not require regeneration.
- The final light and dark readability sheets pass after regeneration, so the
  conditional owner approval is recorded as satisfied.

## Stage 2D: English and Unicode Sinhala fonts

Status: **DONE; owner visual approval recorded 2026-10-24**.

Feature commit: `ffc53af`.

### Catalog, loading, and model

- The English picker contains Inter plus all 41 requested English families,
  grouped as Clean sans, Bold and condensed display, Script and handwriting,
  Serif, and Fun and pop. The Unicode Sinhala picker contains Noto Sans
  Sinhala plus 30 Stage 2D families: the 28 families represented by the 29
  owner binaries, Noto Serif Sinhala, and Gemunu Libre. Nirmala UI is absent.
- Document version 10 and style-preset version 4 add a separate
  `sinhalaFontFamily`, with strict migrations from document v9 and preset v3.
  English defaults to Inter and Sinhala defaults to Noto Sans Sinhala. Global
  and selected-cue changes continue through the reducer and remain undoable.
- Picker search, categories, native radio keyboard behavior, font-name
  previews, actual available weights, and load/failure status are exposed in
  the existing non-modal Fonts pane. Missing weights and italic are never
  synthesized. FM Abhaya remains Regular 400 and keeps its reviewed behavior.
- Only Inter and Noto Sans Sinhala are on the startup load path. Other families
  load when selected or when a visible picker row needs its typeface; export
  waits only for the families referenced by the document. Font load failure is
  visible and blocks export instead of silently producing an unchecked file.
- `data/fonts/stage2d-font-inventory.json` records each asset path, SHA-256,
  byte size, verified weights, package/source URL, version, and license record.
  Fontsource packages are pinned in the evidence to version 5.3.0. The copied
  owner-binary hash set exactly matches the 29 unchanged source files under
  `Test/Fonts/UnicodeSinhala/`.
- Stage 2D adds 1,371,772 bytes of English assets and 6,805,068 bytes of
  Sinhala assets, 8,176,840 bytes total. These are static deploy assets, not a
  startup JavaScript bundle increase.
- WARNA is the largest added family at 1,374,584 bytes. Its first fresh-browser
  FontFace load in Headless Chrome 153 on Windows measured 86.7 ms; an immediate
  repeat with the OS file cache warm measured 38.0 ms. These local figures are
  evidence, not a claim about Vercel cold-network latency.
- The 88 files in `Test/Fonts/Legacy-other/` remain outside the enabled picker.
  They belong to Stage 2E owner QA and no FM key data is persisted by Stage 2D.

### Per-font checks (2026-10-24)

The static test found every code point needed by the eight required shaping
samples in all 29 owner TTF cmaps (ZWJ is a shaping control, not a visible
glyph). The real-browser sheet loaded every picker family. All 31 Sinhala
picker entries changed rendered ink for every required consonant/sign pair.
This automated ink check detects a missing visible mark; it does not approve
the quality or placement of shaping.

| Font | Browser load | Required cmap / package coverage | Visible-ink check | Review note |
|---|---|---|---|---|
| Noto Sans Sinhala | PASS | bundled core | PASS | visual review pending |
| Noto Serif Sinhala | PASS | Fontsource 5.3.0 | PASS | visual review pending |
| Gemunu Libre | PASS | Fontsource 5.3.0 | PASS | visual review pending |
| Abhaya Libre | PASS | PASS | PASS | visual review pending |
| AdBhashitha | PASS | PASS | PASS | visual review pending |
| AF Sigiri | PASS | PASS | FAIL (`යී`) | hidden from picker: owner-confirmed long-ී loss after ය would silently change words |
| AFSandarenu | PASS | PASS | FAIL (`යී`, `ඞ්`, `ඞේ`) | hidden from picker: owner-confirmed missing/stray glyph defects would silently change words |
| Atlas-Chirani | PASS | PASS | PASS | decorative; swash/line-box review pending |
| Maname | PASS | PASS | PASS | visual review pending |
| UN-Abhaya | PASS | PASS | PASS | Regular 400 and Bold 700 |
| UN-Alakamanda | PASS | PASS | PASS | visual review pending |
| UN-Arundathee | PASS | PASS | PASS | visual review pending |
| UN-Basuru | PASS | PASS | PASS | visual review pending |
| UN-Bindumathi | PASS | PASS | PASS | visual review pending |
| UN-Davasa | PASS | PASS | PASS | visual review pending |
| UN-Derana | PASS | PASS | PASS | visual review pending |
| UN-Dharanee | PASS | PASS | PASS | visual review pending |
| UN-Disapamok | PASS | PASS | PASS | visual review pending |
| UN-Ganganee | PASS | PASS | PASS | visual review pending |
| UN-Gemunu | PASS | PASS | PASS | visual review pending |
| UN-Gurulugomi | PASS | PASS | PASS | visual review pending |
| UN-Imanee | PASS | PASS | PASS | visual review pending |
| UN-Indeevaree | PASS | PASS | PASS | visual review pending |
| UN-Isiwara | PASS | PASS | PASS | visual review pending |
| UN-Malithi | PASS | PASS | PASS | visual review pending |
| UN-Rajantha | PASS | PASS | PASS | visual review pending |
| UN-Rashmi | PASS | PASS | PASS | visual review pending |
| UN-Samantha | PASS | PASS | PASS | visual review pending |
| UN-Sandhyanee | PASS | PASS | PASS | visual review pending |
| WARNA | PASS | PASS | PASS | largest added family; visual review pending |
| Yaldevi Colombo | PASS | PASS | PASS | visual review pending |

The English package faces all loaded in the browser and render
`Hello Skincare 123`. Mixed Sinhala/English rendering is split by script in the
shared renderer; no automated cmap or load fallback candidate was found. The
contact sheet remains the owner gate for visual fallback or shaping defects.

### Verification and pending owner review

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS, 1,074 passed and 53 opt-in tests skipped.
- Shared-renderer preview/export parity passes for every picker family at 9:16,
  1:1, and 16:9 with Sinhala, English, and mixed text at three cue times.
- Targeted Playwright: PASS, four visual checks (Fonts inspector and Sinhala
  contact sheet in light and dark). The production CSP suite also treats the
  development-only contact-sheet route as a 404.
- APPROVED (owner, 2026-10-24):
  `caption-fonts-inspector-light-win32.png`,
  `caption-fonts-inspector-dark-win32.png`,
  `caption-sinhala-font-contact-sheet-light-win32.png`, and
  `caption-sinhala-font-contact-sheet-dark-win32.png`.
- APPROVED (owner, 2026-10-24): the refreshed Sinhala contact sheet, including
  Atlas-Chirani's decorative rendering. AF Sigiri and AFSandarenu are recorded
  as known-defect fonts and remain hidden from the picker.
- The Templates inspector baselines were also refreshed because the v10 model
  now gives legacy single-Noto template configurations an explicit Inter
  English run. The owner approved them with the Stage 2D font visuals on
  2026-10-24.

## Stage 2F: editor-shell polish and font defect fixes

Status: **DONE; owner visual approval recorded 2026-10-24; label follow-up snapshots PENDING**.

Feature commit: `cc4ed1a`.

### Implemented

- AF Sigiri and AFSandarenu remain in the immutable inventory and contact sheet,
  but are excluded from the Sinhala picker with their owner-confirmed defect
  reasons. Atlas-Chirani remains selectable with a visible `Decorative` tag.
- The browser visible-ink matrix now evaluates every Sinhala consonant against
  every required vowel sign. Its report also preserves the owner-confirmed
  contextual failures (`යී`, `ඞ්`, and `ඞේ`) that a single base-consonant
  comparison could not identify reliably.
- The top bar now has three stable zones: brand/project title, one centered
  Undo/Redo history pill, and an account menu separated from Export MP4. The
  account menu shows the verified email, icon-labeled System/Light/Dark choices,
  and Sign out; arrow keys, Escape, focus restoration, disabled history states,
  and narrow-width reachability are covered.
- Duplicate Undo/Redo buttons were removed from the timeline. The existing
  shortcuts and shortcut help remain unchanged.
- Desktop inspector tabs no longer expose a close action that could leave an
  empty pane. The close action remains available for the small-screen sheet.
- The Captions tab now groups its two equal-width source choices, aligned
  Transcribe/Add actions, separated Remove All action, and an Import SRT card.
  Existing confirmation, labels, test hooks, and Unicode-only document behavior
  are unchanged.
- The Fonts pane uses vertically stacked full-width searchable cards, bounded
  scroll lists, sticky category headings, selected rows, ellipsized font names,
  weight chips, review tags, and arrow-key selection. Unicode Sinhala and the
  single approved Legacy (FM Abhaya) choice have explicit group headings.

### Verification (2026-10-24)

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- `npm test`: PASS, 1,077 passed and 53 opt-in tests skipped.
- Targeted Playwright editor/font run: PASS, 37 checks after one transient test
  auth-stub sign-in failure was rerun successfully. No application assertion or
  snapshot failed on the successful run.
- No live tests were run. No document model, renderer, mapping, SQL, auth flow,
  transcription, executor, gate, or export-pipeline behavior changed.

### Refreshed snapshots — APPROVED (owner, 2026-10-24)

- New: `top-bar-light-win32.png`, `top-bar-dark-win32.png`,
  `caption-captions-inspector-light-win32.png`, and
  `caption-captions-inspector-dark-win32.png`.
- Refreshed for the header/panel layout: light and dark `caption-templates`,
  `caption-styles`, `caption-fonts`, `caption-presets`, `caption-display`,
  `caption-transitions`, and `caption-position` inspector baselines.
- Refreshed font defect evidence:
  `caption-sinhala-font-contact-sheet-light-win32.png` and
  `caption-sinhala-font-contact-sheet-dark-win32.png`.
- The owner approved the light and dark top bar, Captions, Styles, Templates,
  Display, Transitions, Position, Presets and Fonts inspector baselines, plus
  the refreshed Sinhala font contact sheet, on 2026-10-24.

### Legacy source-label follow-up

Commit `1cee226` shortens both visible legacy source choices to `Legacy FM`,
with `FM Abhaya` displayed as smaller secondary text. The accessible SRT label
remains explicit (`Legacy FM, FM Abhaya`). Typecheck, lint, 1,077 offline tests,
and the two affected browser snapshots pass. The refreshed
`caption-captions-inspector-light-win32.png` and
`caption-captions-inspector-dark-win32.png` baselines are **PENDING owner
approval**; no previously approved snapshot is reopened.

## Stage 2E: remaining legacy-font owner-QA pool

Status: **IMPLEMENTED AND ENABLED; retained-font owner reviews and refreshed Fonts snapshots PENDING**.

Feature commit: `fb56f93`.

The existing inventory was rerun over all of `Test/Fonts/**` before selecting
the QA pool. It found 174 total files / 165 distinct hashes, including 145
legacy files. The approved pool rule selects 130 legacy paths / 123 distinct
binaries: every `hidden-pending-qa` entry plus all 88 files under
`Test/Fonts/Legacy-other`. Exact duplicate binaries are represented once on the
review sheets while every alias remains in
`data/fonts/legacy-font-qa-inventory.json`. The ten previously excluded
decorative or incomplete 4u binaries remain excluded.

`scripts/font-inventory/stage2e-qa.mjs` derives a 126-code-point coverage set
from mapping version 8 and records cmap coverage per distinct binary. Cmap
presence is explicitly not visual approval. Wije 4, 5, 6, 7 and 8, Aloka, and
H. Somananda remain marked `likely-incompatible` from the owner's Latin-1
quick check even where the cmap-only percentage is higher. A mapped cmap entry
can still contain the wrong or unusable glyph.

The Playwright review harness renders the ten current Sinhala golden sentences
for each distinct binary across seven sheets under
`Test/evidence/phase3_6-legacy-font-qa/`. Chromium loaded 120 of 123 binaries.
It rejected `s_sar_1.ttf`, `v-__0010.ttf`, and `v-__0011.ttf`; those rows are
visibly labeled as browser-load failures and show fallback text.

Stage 2E-2 feature commit `d024394` initially enabled the 120 Chromium-loadable
distinct binaries as local, on-demand assets. Owner decision follow-up `4db8c6e`
rejects and unbundles Aloka, H. Somananda, and Wije 4-8. The final enabled set is
113 binaries totaling 11,375,280 bytes; the three browser-rejected binaries also
remain hidden. Stable document font IDs are additive; retained entries are
`owner-pending` and visibly tagged `Needs review`. Rejected saved IDs visibly
fall back to FM Abhaya rather than crashing or silently mutating the document.
Startup remains Inter and Noto Sans Sinhala only. The selected legacy font is
loaded for preview/export, mapping-v8 coverage is checked per font, and missing
keys remain visible through the explicit Noto fallback and export confirmation.
Chromium loaded and drew golden sentence 1 in all 113 enabled fonts. The largest
binary, `TharuDigitalMahasen.ttf` (273,072 bytes), cold-loaded locally in 31.5 ms.

Detailed coverage, aliases, exclusions, enablement results, and the owner-review
list are in `Test/evidence/phase3_6_legacy_font_qa.md`. The refreshed light/dark
Fonts-inspector baselines and all per-font approvals remain PENDING owner action.

Verification on 2026-10-24: typecheck and lint passed; Vitest passed 1,083
tests with 53 opt-in tests skipped; the dedicated Playwright contact-sheet test
passed 1/1. No live tests ran.

The rejection follow-up verification on 2026-10-25 passed typecheck and lint;
Vitest passed 1,092 tests with 53 opt-in tests skipped; enabled-font Chromium
checks passed 2/2; and the refreshed, pixel-identical Fonts-inspector checks
passed 2/2. No live tests ran.

## Later stages

- Stage 3 (more transitions): **NOT STARTED**.
- Stage 4a-4d (voice sweep and timing): **NOT STARTED**.

## Stage 2G: MP4 export resolution and quality

Status: **IMPLEMENTED AND VERIFIED LOCALLY; light/dark dialog snapshots PENDING owner approval**.

Feature commit `732aaab` adds Original/1080p/720p resolution choices and
High/Medium/Low quality tiers to a keyboard-operable export dialog. Upscaling
choices are disabled, aspect ratio is preserved with even dimensions, the
actual output dimensions and estimated size are shown, and the last confirmed
choice is remembered locally. Output remains MP4 with H.264 video and copied
AAC packets; WebM and MOV remain a Phase 6 recommendation.

The nine-combination golden-fixture run passed for every resolution and quality.
It verified dimensions, H.264/AAC codecs, browser playability, source duration,
23.976 fps and rotation metadata. Shared-renderer parity covers Unicode
Sinhala, English, mixed text, FM Abhaya, one 4u font and one Other legacy font
at all three resolutions. Full measurements and the exact environment are in
`Test/evidence/export_options.md`.

Verification on 2026-10-25: typecheck and lint passed; Vitest passed 1,103
tests with 53 opt-in tests skipped; the export-option browser suite passed 4/4,
the existing export proof passed 2/2, and the enforced production CSP gate
passed 1/1 with zero violations. No live tests ran. The new
`export-options-light-win32.png` and `export-options-dark-win32.png` baselines
are **PENDING owner approval**.
