# Styles and Transitions panel complexity

## Problem

The right inspector is about 340 px wide and currently combines several large
browsers into one vertically scrolling column:

- 32 built-in style templates, each with a preview, description, and color
  variants. Two-column cards force template names to wrap to three lines.
- 22 transition effects in five groups, with another grid of small previews.
- Secondary controls (fonts, presets, display overrides) sit below the primary
  lists, producing nested scrolling: the editor root, the inspector body, and
  the template list each scroll independently.

The panel is functional but slow to scan on desktop and awkward on mobile,
where the inspector already opens below the fold. The goal is to reduce visual
density and scrolling without changing rendering, export, or persistence
behavior.

## Options

### Option A — Accordion the sub-sections

Collapse Styles into four disclosures (Templates, Style, Fonts, Presets) and
Transitions into its five groups, opening one section at a time. Keep the
current card grid.

- Effort: 1–2 days.
- Risk: Low. Mostly markup, CSS, and focus/keyboard tests; no data changes.
- Trade-off: Faster first paint and less scrolling, but 32 templates still
  compete for attention inside a narrow panel, and names will still wrap.

### Option B — Wider single-column template list (recommended)

Give the template browser a single-column list at the inspector's full width,
with the preview, name, and color variants on one row or a compact two-line
card. Move fonts/presets behind an accordion or a secondary tab so the primary
list is one scroll region. On mobile, open the picker as a full-width sheet
instead of squeezing it under the timeline.

- Effort: 2–3 days.
- Risk: Medium. Requires panel layout changes and refreshed visual baselines;
  no renderer or export changes.
- Trade-off: Best scanability for the 32 templates; adds a small amount of
  vertical height per card. Reuses existing template data and actions.

### Option C — Separate style library panel

Move templates and transitions into a full-screen library opened from the
Styles/Transitions tabs, with search, recent/favorite templates, and grouped
transition previews. The inspector keeps only the active style controls.

- Effort: 4–6 days.
- Risk: Medium–high. New overlay/sheet state, keyboard and focus management,
  mobile behavior, and a larger set of visual and interaction tests.
- Trade-off: Strongest long-term organization, but the largest change surface
  and the most new UI to maintain.

## Recommendation

Choose **Option B** first. It directly addresses the narrow two-column grid,
three-line names, and unnecessary scroll competition while keeping the existing
template model. Add the accordion from Option A for fonts/presets as part of
the same change. Defer the full-screen library (Option C) until search,
favorites, or custom template management become requirements.

Success criteria: one vertical scroll container on mobile, no template name
wrapping beyond two lines at the current panel width, and the full template
list reachable without scrolling past font/preset controls.
