# CaptionDeck — Color & Interface Direction

Source: Cosmetics.lk lotus logo. Sampled colors: sand `#DCAF86`, copper `#BA8152`. Tokens live in `tokens.css`.

## Intent
- **Who:** a Cosmetics.lk media-team editor fixing Sinhala/English captions on a vertical video, often for a long session.
- **Verb:** correct timing and text, pick a style, export.
- **Feel:** calm, warm, precise — a dark editing room lit by one copper lamp. Not "SaaS blue", not neon.

## Direction
| | |
|---|---|
| Domain | lotus, copper foil, sand, cosmetics packaging, subtitle timeline, film grading suite |
| Color world | copper, sand, clay, warm charcoal, ivory paper |
| Signature | The **copper playhead + active cue**: the only saturated element on screen is the thing being edited. Copper never decorates; it marks "now" and "primary action". |
| Rejected defaults | blue accent → logo copper · neutral gray panels → warm-tinted charcoal · gradients/glow → flat tonal surfaces |
| Depth | Tonal surface steps + low-opacity borders. No shadow stacking. |

## Palette (60 / 30 / 10)
60% canvas + surface-1, 30% text and borders, 10% copper. One accent only.

| Token | Dark | Light | Use |
|---|---|---|---|
| canvas | `#14110E` | `#FBF8F4` | app bg, sidebar (same as canvas, border only) |
| surface-1 | `#1B1713` | `#FFFFFF` | timeline, panels |
| surface-2 | `#221D18` | `#F5EFE8` | cards |
| surface-3 | `#2A241E` | `#FFFFFF` | menus, popovers, modals |
| input | `#100D0B` | `#F1EAE1` | inset fields (darker than parent) |
| text-primary | `#F4EDE4` | `#2A211A` | values, captions text |
| text-secondary | `#C9BDAE` | `#5E5043` | labels |
| text-tertiary | `#9A8D7E` | `#7D6D5E` | metadata, timestamps |
| accent | `#BA8152` | `#8A5A33` | primary button, playhead, active cue |
| accent-text | `#DCAF86` | `#8A5A33` | links, active tab text |
| on-accent | `#1A120B` | `#FFFFFF` | text on primary button |

Semantic (desaturated on dark): success `#7FB38A`, warning `#E3B15C`, danger `#E5877A`, info `#86AFCF`. Light: `#2F7A4A`, `#8A5F00`, `#B3392C`, `#2C6A94`.

## Contrast (computed, WCAG relative luminance)
| Pair | Ratio | Result |
|---|---|---|
| text-primary on canvas (dark) | 16.2 | pass |
| text-secondary on surface-1 | 9.7 | pass |
| text-tertiary on surface-1 | 5.5 | pass |
| accent-text `#DCAF86` on canvas | 9.4 | pass |
| accent `#BA8152` on canvas | 5.7 | pass (icons/large UI/text) |
| on-accent `#1A120B` on accent | 5.6 | pass |
| **white on `#BA8152`** | **3.3** | **fails for normal text — never use** |
| `#BA8152` on white | 3.3 | fails — use `#8A5A33` on light |
| text-disabled on surface-1 | 3.1 | disabled only |
| Light: text-primary / secondary / tertiary on canvas | 14.9 / 7.3 / 4.7 | pass |
| Light: `#8A5A33` on white, white on `#8A5A33` | 5.9 | pass |

Not yet checked: focus ring against every surface, and the caption-style colors on real footage.

## Rules
1. Components use tokens only; no hex in component code.
2. Same hue on all surfaces; lightness shifts only. Steps stay small (~3–5% lightness).
3. Hierarchy from size + weight + color together: value 600/primary, label 500/secondary, meta 400/tertiary. Tabular numbers on every timestamp.
4. Never rely on color alone: warning and danger always pair with an icon and text (warning gold `#E3B15C` sits close to copper).
5. Radius scale 6 / 10 / 16. Nested radius = inner + padding. Spacing on a 4 px grid.
6. Every control needs default, hover, active, focus, disabled. Data needs loading, empty, error.
7. Motion under 300 ms, ease-out `cubic-bezier(0.23,1,0.32,1)`, only transform and opacity. Honor reduced motion.
8. Hit areas 40–44 px.

## Components (key values)
- **Primary button:** 36 px high, 12/16 padding, 10 px radius, 14/500, `accent` fill, `on-accent` text; hover `accent-hover`, pressed `accent-press` + `scale(.97)`.
- **Secondary:** transparent, `border`, `text-primary`; hover `surface-2`.
- **Input:** `input` fill, `border-soft`, focus ring `focus-ring`.
- **Cue chip (timeline):** `surface-2`, `border`; selected: `accent-wash` fill + `accent` 1 px edge.
- **Playhead:** 2 px `accent`, with a small top handle.
- **Status:** a tinted wash plus an icon, never a color-only dot.

## Video caption colors (separate from UI)
Drawn on footage, so they are content, not chrome: white `#FFFFFF` + black outline; green `#7CFF6B`; orange `#FF8A3D`; cyan box `#22D3EE`; gold block `#F5C542`. These need testing on bright and dark real frames, with Inter and FMAbhaya at weight 400. They are proposed values, not verified.

## Brand assets
- `logo.png` is the logo trimmed to its content box with a transparent background.
- `favicons/favicon-{16,32,48,180,192,512}.png` use the same mark. The copper reads on both light and dark browser tabs.
- A transparent PNG has no tab background; if the mark looks thin at 16 px, add a rounded `#14110E` plate behind it.

## Mode toggle (System / Light / Dark)
- Three-state segmented control (`role="radiogroup"`, arrow keys move and select). Default is **System**.
- `theme-toggle.js` resolves the preference and writes `<html data-theme="light|dark">`. Include it in `<head>` before first paint so there is no flash.
- The choice is stored per browser (`captiondeck-theme`) in try/catch; with storage blocked it falls back to System. Following the OS setting live is supported while System is selected.
- `tokens.css` sets `color-scheme` per theme, so native scrollbars, form controls and the caret match.
- Placement: editor top bar (right side) and the login page corner. Export and preview frames are never affected by the theme.
