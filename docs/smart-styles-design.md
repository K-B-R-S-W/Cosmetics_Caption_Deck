# Smart Styles: design (Phase 8)

Status: the first part (highlight key words, three packs) is built and committed (`277a760`). The sections below up to "Build order" are the original proposal; where they differ, the code is right. The add-ons further down are built; see "What was built" at the end.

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

## Decided for the first part

- "Find them" runs on the layer being edited.
- Three packs.
- Basic has a one-press "Highlight key words" switch.

## Agreed add-ons

The team needs a different look from day to day, so templates are built from parts that combine: a layout, a look and a motion.

- **Layouts:** two-level captions, big title behind the person, one word at a time, lower bar, stacked left.
- **Looks:** 3D gold, clean white, neon, marker box, gradient, Cosmetics.lk brand.
- **Motions:** pop, slide up, punch zoom, typewriter.

How the team uses them: about ten hand-picked ready templates, "Surprise me" to shuffle to another good combination, a prompt box where Gemini picks the parts (it never writes code or draws), and "Save mine".

Other add-ons:

- **Brand kit:** Cosmetics.lk colours and fonts.
- **Punch-in zoom:** on the key lines already picked.
- **Offer badges:** discount, price, free delivery, Koko / MintPay. Suggested from the captions; the person always confirms the text and figures.
- **Sound effects:** pop and swoosh on key words. Only sounds we are licensed to use.
- **Background dim or blur:** uses the person cut-out.
- **Progress bar.**

**No end card.** The team adds its own closing black screen with the logo and phone numbers. Nothing here adds contact details or a closing logo.

## Behind the person: trial result

Tried on the BB Lab video with MediaPipe selfie segmentation, outside the app. Edges were steady across the frames checked, held products stayed solid, and cutting out the person took about 22 ms per 720x1280 frame on a desktop GPU.

Rules for the real feature:

- Place the title from the cut-out, so the head covers only the bottom of the letters.
- Use it only while a person is on screen (not on product-only shots or the closing black screen).
- Keep titles high: only the person is cut out, so a low title would cover products on the table.
- One or two words, for a few seconds.

Not tested: phones, Safari, dark or busy backgrounds, fast movement, Sinhala titles, real export time. The app will need the library as a dependency and the model file served by the app itself.

## Add-on build order

1. Two-level captions, 3D gold, behind the person.
2. Brand kit and punch-in zoom.
3. Ready templates, Surprise me, Save mine (more layouts, looks and motions).
4. Offer badges.
5. Prompt box.
6. Sound effects.

Background dim or blur and the progress bar are small and fit beside step 2.

Each step ends with unit tests, browser tests (new and classic UI) and a live check.

## What was built

All agreed add-ons, with no end card. Settings live in `smartStyle.design`, so no migration is needed.

- A design layout replaces word highlight, sweep and entrance transitions for that project; "Plain" turns it off.
- The person model (`selfie_segmenter`, MediaPipe) is served by the app. `npm run dev` and `npm run build` copy the WebAssembly files into `public/mediapipe/`. The CSP now allows `'wasm-unsafe-eval'` (WebAssembly only).
- Sound effects are generated in code.
- The prompt box applies one design; it does not offer previews.
- "Save mine" is kept in the browser, not in the account.
- A paused preview shows entrances finished.

Checked live on one 720×1280 video: templates, Surprise me, the prompt box, badges, zoom, blur, progress bar, title behind the person and a full MP4 export with sound effects (76 s of video, under 3 minutes to export). Not checked: phones, Safari, HEVC, dark backgrounds, fast movement, Sinhala titles behind the person.

## Instructions from a prompt

Smart Styles is locked until the project has a caption with text and timing (worked out from the captions, no stored flag). The transcription prompt is unchanged.

"Describe it" asks Gemini for instructions (`lib/captions/scene.ts`): all captions, or exact words of a caption, with position (front, behind, behind then front), entrance, size, tilt, fonts, colours, outline, box, glow and 3D sides. Every field can be edited by hand. Each prompt saves a version; going back keeps unsaved hand edits as one too. A follow-up changes only what it names. Word instructions follow their words when captions are re-split. What cannot be done is said in the answer.

## Limits removed

- Pieces drawn by an instruction, titles behind the person and badges can be picked on the preview: drag to move, corner to resize, top dot to turn (snaps to level), arrows to nudge, Esc to finish (`lib/editor/stagePick.ts`).
- Instructions have keyframe steps (position, size, tilt, opacity, colour, own easing, counted from the start or the end), an exit, a repeating loop and effects drawn in code: sparkles, confetti, hearts, star burst, fire, shine, light rays, bubbles, snow (`lib/renderer/keyframes.ts`, `lib/renderer/effects.ts`). Growth never pushes words past the frame.
- Behind-the-person height is measured for every caption that needs it and saved in `design.heads`, without an undo step (`setProjectEffect` with `quiet`). New captions are measured when they appear.
- Retyped words keep their instruction when they are similar enough (60%, 4 letters or more); otherwise the instruction asks which words to use.
- A prompt gives up to 3 named options when the request leaves room for taste; the first is applied and the others can be swapped in.
- Brand kit: colours and fonts used by the brand look, titles, badges, the progress bar and prompts.
- Layouts can use the look's word highlight, the caption's own word highlight settings, or none.
- Saved designs ("My designs") live in the account once `20261222100000_smart_styles_saved_designs.sql` is applied, in the browser until then. The same migration adds a Gemini call limit shared by all servers (memory limit until then) and clears word timing copies of caption words when a project is deleted.
- `npm run test:e2e:devices` runs the redesigned editor on Safari's engine and phone sizes.

## Bring forward and Send backward

Right-click a caption on the timeline, or anywhere on the video, to move it one step: in front of everything, behind the presenter (still over people in a picture added to the video), or behind everyone. The place and look do not change. A caption inside a chosen range moves the whole range.

- Kept per caption in `design.depths` (`lib/captions/depth.ts`), over whatever an instruction says. Titles behind the person use the key `title:<caption id>`. Split, regrouped and duplicated captions keep the step.
- "Behind everyone" goes behind people only. The rest of an added picture is part of the video, so words show over it.
- The presenter is found by a second model, `magic_touch` (`lib/segmentation/presenterFinder.ts`), which cuts out whatever is at one point. It starts from the widest person low in the frame, or from the point saved by "This is the presenter". Legs and hands it misses are filled in from the person model. It is loaded only when something is on the middle step, and runs on the device: no Gemini.
- Both models use version 0.10.21 of the MediaPipe library, fixed on purpose. In 1.5.0 the point model takes about 5 seconds a frame, and the library sends usage logs to Google. The person model gives the same masks in both.
- Heights above the head are now measured from the presenter (`headsVersion: 2`), so an added picture no longer pushes a caption to the top. Older projects are measured again when opened.
- The person model misses clothes such as a white towel. For a caption on the last step the app looks once, at three moments, for a point that cuts out the person in the added picture together with their clothes, and keeps it in `design.covers` (`useCovers.ts`). Its size and colour are kept too, and it is ignored on frames that no longer look like that. "Hide caption behind this" on the video adds a point by hand (up to six per caption), for anything else, such as a hand, a stomach or a product.
- Picture cards (a photo in a frame, laid over the video) are found by their four straight edges (`pictureCards.ts`), and only count when other moments of the same shot do not have them, so boxes on a shelf are left alone. Behind the presenter goes over a card; the last step goes behind it.
- When the picture is blurred the presenter model can run over into the room. If more than a fifth of what it cut out is not a person, only the part that is a person is kept.
- When the presenter cannot be told apart, the middle step goes behind everyone.

Checked on a 1080×1920 video with added pictures of people. Preview plays at about 15 frames a second while a caption is on the middle step; the export keeps every frame.

### Steady outlines in exports

The models look at one frame at a time, so outlines can jump and letters behind someone blink. An export reads 12 frames ahead (`lib/segmentation/steadyCutouts.ts`): where the outlines of nearby frames disagree, the frames whose picture looks the same at that point decide. In a flash of light, the outlines from just before and after are used. The preview still works one frame at a time.
