# Smart Styles: design (Phase 8)

Status: proposal, nothing built. Decide the open questions at the end, then build.

## What the person sees

A new **Smart Styles** tool in the Advanced rail (and a "Highlights" card in Basic), with two sections:

1. **Styles**: six style packs shown as cards with a live preview. A pack says how a marked word or line looks (bigger, a different colour, bold, a box, a tilt). Picking a pack switches it on.
2. **Big moments**: a three-way **Few / Some / Many** control, a **Find them** button, and the list of marked words and lines. Each can be switched off or on by hand, and any word can be marked by hand from the caption list.

Nothing happens until the person presses **Find them**. The result appears as one undoable edit. Marks are plain data in the project, so they can be edited, undone, saved, and drawn by the same renderer for preview and export.

## How it works

1. **Marking (server, Gemini).** The browser sends the caption text only (never audio or video): cue ids and words. A new route `POST /api/projects/[id]/smart-styles` returns, per cue, the word indexes worth stressing and whether the whole line is a key line. Output is a JSON schema, validated on the server, and capped (at most 1 in 3 words, 1 in 4 lines at "Many").
   - Few / Some / Many is a threshold on the model's own score (0 to 1) and is applied on the device, so moving the control never calls Gemini again.
   - House-style route: auth, same-origin, rate limit, the project must belong to the person (see `tests/phase5-route-protection.test.ts`).
   - Uses the existing model setting, and the person's own key when `OWN_KEY_ENABLED` is on.
2. **Storage.** The existing optional `smartStyle` container in document v18: `{ pack, level, marks: [{ cueId, words: number[], line: boolean, score }], off: [...] }`. No migration needed.
3. **Drawing.** `renderCaptionsOf` already draws each layer's current caption. A pack adds per-word style overrides (scale, colour, weight, box, rotation) for marked words, and a line scale for key lines. Same function, so preview and export cannot differ. Golden-frame tests per pack.
4. **Editing.** Text edits shift word indexes, so marks are stored per cue with the word text and re-matched after an edit; a mark that no longer matches is dropped.

## Limits and risks

| Risk | Plan |
|---|---|
| Sinhala and mixed text | Words are split the same way as the highlighter. Test with Sinhala, Singlish and English samples. |
| Cost | One short text call per press, not per frame. Debounce and a daily cap per person. |
| Layers | Marks belong to cues, so they follow a cue between layers. "Find them" runs on the layer being edited, or all layers (open question). |
| Bad suggestions | Always reversible: Few / Some / Many, per-mark switches, undo. |
| Privacy | Caption text only leaves the device, as with transcription today. |

## Build order

1. Document model and pure functions (selection by level, re-matching after edits) with unit tests.
2. Renderer support and the six packs, with golden frames.
3. The route and a fake Gemini for tests.
4. The Smart Styles tool, Basic card, live Chrome check, Playwright.

## Open questions

1. Run "Find them" on the layer being edited only, or on every layer?
2. Is six packs right for a first release, or start with three?
3. Should Basic get an automatic "Highlight key words" switch that does Find + a good default pack in one press?
