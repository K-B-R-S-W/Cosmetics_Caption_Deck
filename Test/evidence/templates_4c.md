# Stage 4c: Voice Sweep templates

Date: 2026-10-26

Feature commit: `24104aa`

Status: implemented and locally verified; colors PENDING owner approval. Snapshots APPROVED by the owner on 2026-10-27 (owner-reported; approval given outside the repo).

## Scope and catalog

The built-in catalog now has 32 unique ids and names. The two additions use
the existing Stage 4a sweep, shared renderer, commands and preset v5 format.
No document field/version, renderer, exporter, word-timing engine, backend,
mapping, font loading, template application command or SQL was changed.
Phase 4 Stage A was not started.

### CaptionDeck Voice Sweep (`voice-sweep`)

- Font: bundled Noto Sans Sinhala; white fill `#FFFFFF`.
- Black outline `#000000`, width `0.18 em`; no background box; shadow blur 0.
- Sweep: gold `#F5C542`, `mode: sweep`, `keepFilled: true`, `direction: ltr`,
  `baseColor: null` (match caption fill), `featherEm: 0.05`.
- Word grouping: 3. Position Y: 0.76, otherwise existing position defaults.
- Entrance: Fade, 420 ms, speed 1.
- `colorApproval: proposed`.

Gold is a warm, visible change from the white base without introducing a
word box. Its contrast is **1.622:1 against white** and **12.948:1 against
the black outline**; white/black is **21:1**. The continuous sweep distinguishes
it from the existing active-word and static white/gold treatments.

### CaptionDeck Voice Sweep Box (`voice-sweep-box`)

- Font: bundled Noto Sans Sinhala; white fill `#FFFFFF`.
- Black outline `#000000`, width `0.14 em`; shadow blur 0.
- Black pill: opacity 0.90, padding `0.4 em`, radius `0.32 em`.
- Sweep: orange `#FF8A3D`, `mode: sweep`, `keepFilled: true`, `direction: ltr`,
  `baseColor: null`, `featherEm: 0.10`.
- Word grouping: 4. Position Y: 0.78, otherwise existing position defaults.
- Entrance: Soft rise, 480 ms, speed 1.
- `colorApproval: proposed`.

Orange gives a larger change from white than the gold treatment, while the
dark pill anchors the text over busy footage. Orange/white is **2.345:1**;
orange/black outline is **8.955:1**. With the 90% black pill composited over
white footage, the conservative 8-bit backdrop is `#1A1A1A`: white/pill is
**17.404:1**, and orange/pill is **7.422:1**.

All other style fields inherit the existing `DEFAULT_GLOBAL_STYLE`. Both
feather values match the existing Display control's 0.05 em increments.

## Variants and contrast gates

The sweep templates use a dedicated six-color list, not `VARIANT_PALETTES`.
Both retain white base text and black outline/box colors. Every variant must
meet these internal readability gates:

- Swept color versus base text: at least **1.5:1**. Identical or near-white
  fills fail the test.
- Base text and swept color versus outline: each at least **4.5:1**. These
  comparisons also measure the outline's contrast against its adjacent fills.
- For the pill, base text and swept color versus the brightest possible
  composited backdrop: each at least **4.5:1**. The test composites over white
  and rounds toward the brighter channel for a conservative bound.

Measured sRGB relative-luminance contrast, rounded to three decimals:

- **Amber `#FF8A3D`**: sweep/base 2.345; sweep/outline 8.955;
  sweep/worst-case pill 7.422.
- **Rose `#FF5D9E`**: sweep/base 2.872; sweep/outline 7.311;
  sweep/worst-case pill 6.060.
- **Mint `#20C7B0`**: sweep/base 2.130; sweep/outline 9.858;
  sweep/worst-case pill 8.170.
- **Sky `#22D3EE`**: sweep/base 1.807; sweep/outline 11.620;
  sweep/worst-case pill 9.631.
- **Coral `#FF4F45`**: sweep/base 3.253; sweep/outline 6.456;
  sweep/worst-case pill 5.351.
- **Blush `#F4C7D4`**: sweep/base 1.504; sweep/outline 13.967;
  sweep/worst-case pill 11.575.

White/outline is 21:1 for every variant, and white/worst-case pill is 17.404:1.
All colors come from `PROPOSED_TEMPLATE_COLORS`. Amber/Coral keep warm emphasis;
Rose/Blush provide pink alternatives; Mint/Sky provide cool alternatives with
the same tested contrast bounds. Numeric gates do not constitute owner visual
approval or approval of every possible source frame.

## Recolor compatibility and reset

`originalColorRoles` reads `sweptColor` for a sweep template's highlight role;
other modes still use `activeWordTextColor`. `recolorConfiguration` additionally
updates `sweptColor` only in sweep mode and preserves `baseColor`, including an
explicit non-null base. Other mode outputs are unchanged.

Before editing template data, the original 30 templates and all 180 recolored
variants were serialized at commit `ac441a3`. Their SHA-256 was:

`ca6155a4bf286f3e0f8ba6dc47deb244f197b8f07d67f6e02aa82d02b77f1494`

`lib/captions/templates.test.ts` recomputes this exact checksum, including
configurations, original color roles, variant metadata and recolored output.
It passes after the sweep changes. The original 30 highlight-mode and Stage
2C cohort tests remain scoped to those original templates.

Tests exercise both additions through global and selected-cue application,
one-step undo, variant recoloring, and a preset v5 save/JSON/reload. All six
sweep fields survive. Selected application leaves global settings and other
cues alone. Reset template colors restores the original sweep color; Reset
highlight returns the existing defaults; Reset selected highlight removes the
override. Existing command/reset semantics were retained.

## Gallery and preview paths

- `StyleInspector.tsx` / `TemplatePreviewCanvas` has an explicit
  `halfSweepPreview` option. Only the two sweep template cards and gallery
  enable it. They paint at **1.5 s of a 3 s sample**, with fixed equal word
  intervals, through the existing `paintFrame` renderer. This shows both colors
  deterministically, without an animation-frame loop.
- Ordinary Styles/Fonts previews and all original template animation paths
  retain their existing behavior. The original reduced-motion preview and
  animation-loop tests remain green.
- Sweep variant swatches show `roles.highlight`, rather than their common
  white first-word accent. Existing template swatches still show `roles.accent`.
- `TemplateReadabilityGallery.tsx` adds the two entries on bright, dark,
  skin-tone and product-shelf frames, with a note identifying the partial
  sweep. All original entries retain their settings and preview path.
- The Templates inspector screenshot scrolls to the final complete card so
  both new treatments and their variant swatches are included.

Browser assertions count 32 gallery entries and check actual dark-frame
canvas pixels for both white base text and gold/orange swept text. The
Templates keyboard path covers apply, variant selection, color reset and
the resulting sweep controls in Display.

## Renderer test coverage

`lib/renderer/templateRenderer.test.ts` covers all 32 templates and adds sweep
checks at 0.25, 1.5 and 2.75 seconds for Sinhala, English and mixed text across
9:16, 1:1 and 16:9. Preview/export inputs produce identical canvas draw,
color, clip and transform traces through the shared renderer.

The new cases include FM Abhaya and the enabled 4u Ajantha font
(`legacy-4u-ajantha-c2ffdc02`), and assert that their actual font families are
used in the draw trace. FM Abhaya has no swept draw before word progress 0.5
and switches the whole word at 0.5. These unit checks use a mock canvas;
the gallery checks real browser raster output, while the existing export-proof
suite independently verifies MP4 video/audio and comparative caption frames.

## Verification

- `npm run typecheck`: PASS.
- `npm run lint`: PASS.
- Full Vitest with `--maxWorkers=2 --disableConsoleIntercept`: PASS;
  123 files passed, 6 opt-in files skipped; **1,411 tests passed, 53 skipped**.
- Final focused template/inspector unit run: PASS, 39/39; strengthened renderer
  run: PASS, 36/36.
- Editor shell: PASS, 54/54; transitions: PASS, 2/2.
- Export-options: PASS, **4/4**, including all nine MP4 resolution/quality
  combinations; both export-options snapshots are unchanged.
- Export-proof: PASS, 2/2.
- Template readability: PASS, 2/2, for all 32 templates and both themes.
- The five browser specs passed together with one worker: **64/64**.
- Final template-focused browser rerun, without snapshot updates: PASS, 6/6.
- Production visual shell: PASS, 18/18, with all files unchanged.
- Production CSP gate: PASS, 1/1, zero violations. Combined production run:
  **19/19** without snapshot updates.
- Live tests, deployments and database actions: not performed.

## Snapshots — approved (owner-reported, 2026-10-27)

Only these four template-related files changed:

- `tests/editor-shell.spec.ts-snapshots/caption-templates-inspector-light-win32.png`
- `tests/editor-shell.spec.ts-snapshots/caption-templates-inspector-dark-win32.png`
  — 32-card catalog, captured at the two new sweep cards and their swatches.
- `tests/template-readability.spec.ts-snapshots/caption-template-readability-light-win32.png`
- `tests/template-readability.spec.ts-snapshots/caption-template-readability-dark-win32.png`
  — added two half-swept treatments on the four existing review frames.

All four snapshots were **approved by the owner on 2026-10-27** (owner-reported;
approval given outside the repo). Approval of the proposed colors and real-frame
readability remains **PENDING (owner action)**. No other snapshot changed. Existing owner
approvals and unrelated pending items remain as recorded in their evidence.
