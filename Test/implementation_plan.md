# CaptionDeck Implementation Plan

## 1. Product goal

CaptionDeck is a private Cosmetics.lk web application for turning short videos (maximum four minutes) into captioned MP4 files.

The core workflow is:

1. Sign in.
2. Create a project and select a local video. The source video remains on the user's device.
3. Generate mixed Sinhala and English captions with Gemini, or import an SRT file.
4. Correct the text and timing without editing the source video.
5. Apply caption styles, word highlighting, positioning, and entrance effects.
6. Preview the exact result.
7. Export an MP4 with captions burned in, and optionally export SRT.

The original video must remain unchanged. Caption data, styles, and effects are stored separately and composited only in the preview and exported copy.

## 2. Evidence reviewed

This plan is based on:

- `captiondeck_v2 (5).html`, the active Phase 1 browser prototype.
- `project_status.md`, the current project status and roadmap.
- `Video-transcription-and-caption-editing-tool (1).md`, the earlier design conversation and experiments.
- `fm_font_test.html`, the reference implementation for FM/4u conversion, mixed-run rendering, paste classification, mapping warnings, and visual test sets.
- `Test/Fonts`, containing 57 legacy font files. The current inventory has 49 byte-distinct SHA-256 hashes; 38 visual design families is a proposed grouping from earlier outline comparison and remains pending team approval. The test page exposes only 29 font choices, so its picker is not evidence that all designs were tested.
- The 15 reference screenshots supplied on 2026-10-03.
- `Design/DESIGN.md`, `Design/tokens.css`, and `Design/theme-toggle.js`, the source of truth for CaptionDeck's copper/sand visual system, dark/light modes, and theme behavior.
- `Design/logo.png` plus the complete supplied `favicon-{16,32,48,180,192,512}.png` brand-asset set.

The reference screenshots show these target capabilities:

- A projects dashboard and new-project upload dialog.
- A vertical-video preview above a horizontally scrollable timeline.
- Timeline zoom, undo/redo, millisecond nudging, adding, editing, deleting, duplicating, and selecting captions.
- Caption generation and SRT import.
- Caption templates, custom styles, font selection, and presets.
- Spoken-word highlighting, selectable highlight colors, and caption word-count controls.
- Caption entrance transitions and animation-speed controls.
- Top, center, and bottom position presets plus X/Y positioning.
- Export controls and a credit display. Credits are not required for the internal MVP.

The screenshots are layout and interaction references from another product. Do not copy the `SinCap` name/logo, its indigo/violet palette, red playhead, product copy, or the defect where early cue chips overlap. CaptionDeck uses its own brand assets and design tokens throughout.

## 3. Feasibility conclusion

All visible caption styles and effects in the reference screenshots can be added to CaptionDeck.

The current canvas renderer already supports the basic mechanism: it draws video frames and caption graphics into the same canvas for preview and MP4 export. It can be extended with font templates, per-word coloring, backgrounds, shadows, scaling, fading, sliding, and position controls.

Two technical changes are required before advanced effects are reliable:

1. Captions must have stable IDs and millisecond timing instead of relying only on mutable array positions and decimal seconds.
2. Each rendered caption cue must contain word timing metadata. The tested transcription routes provide sentence timing, not reliable word timing, so proportional word timing derived from the sentence interval is the default. It must be marked `approximate` in the document and UI. Provider word timing may replace it only after that provider passes the transcription-quality gate; users may also correct word boundaries manually.

Preview and export must call the same rendering functions. A style or transition is not complete if it looks different in the downloaded MP4.

FM/4u/NPW legacy Sinhala fonts are feasible but require a separate rendering boundary. Caption text remains Unicode for editing, wrapping, highlighting, persistence, search, and SRT export. When a verified legacy font is selected, Unicode Sinhala runs are converted to the font's ASCII key codes only while building cached canvas draw runs. English, digits, and punctuation remain unconverted and render with a bundled Latin font because punctuation code points inside FM fonts may display Sinhala glyphs.

## 4. Revised delivery order

The original roadmap placed the Next.js migration after timeline and styles. The safer implementation is to introduce a minimal Next.js foundation and access gate during Phase 2, then build the timeline and style system as reusable React/TypeScript modules. Authentication must exist before a server route can spend Gemini quota; hiding the key on the server does not prevent anonymous abuse by itself. This also prevents a large plain-JavaScript timeline from being written once and rewritten immediately afterward.

The phases below preserve the completed Phase 0 and Phase 1 work while adjusting the remaining order. The cross-cutting UI design system in §6A is established before Phase 2 screen work so login, dashboard, editor, panels, and states do not diverge.

## 5. Phase 0 — risk spikes

Status: completed, pending a final evidence check.

Existing outcomes:

- Browser audio extraction was tested.
- Gemini transcription was tested with mixed Sinhala and English audio.
- Canvas caption rendering was tested.
- Client-side MP4 output using Mediabunny was tested.
- The source audio can be passed through to the exported file.

Exit verification:

- Confirm that the exported MP4 plays in Chrome, Edge, VLC, Android, and iPhone Photos.
- Confirm audio/video duration and synchronization against the source.
- Record export time and memory use for representative 30-second and four-minute videos.
- Confirm the selected Sinhala font is embedded or loaded before the first exported frame.
- Establish an input compatibility matrix from real fixtures. The production baseline is MP4 containing H.264 video and AAC audio. Test iPhone HEVC `.mov`, rotated phone footage, WebM, missing audio, and audio codecs that cannot be copied into MP4.
- Create a manually verified mixed Sinhala/English ground-truth transcript with human-marked cue start/end boundaries, then record text accuracy and boundary timing accuracy across five independent runs.
- In the actual development Supabase project, enable Supabase Cron/`pg_cron` and prove that an hourly job can invoke the secured cleanup Edge Function, record run history, and recover after one forced failure. Do not depend on Vercel Hobby cron; it supports only daily schedules with hour-level imprecision.
- Deploy a preview Vercel Node function with Fluid Compute and explicit `maxDuration: 300`, then measure upload-finalization, Storage download, Gemini processing, parsing, and database-write time for five four-minute fixtures. Record p50, p95, maximum, platform timeouts, and provider timeouts before selecting it as the transcription executor.
- Accept the Vercel executor only if every spike run completes and p95 is no more than 240 seconds, leaving at least 60 seconds of platform headroom. If it fails, Phase 2 must stop and choose a longer-running paid/external worker; a Supabase free Edge Function is not the fallback because its current wall-clock limit is 150 seconds.

**Model re-validation note (2026-10-15):** Phase 0 transcription measurements
were taken on `gemini-2.5-flash` and must be re-validated for Sinhala accuracy,
timestamps, latency, and cost on `gemini-3.1-pro-preview`. The replacement is a
Preview model that can change or be retired on short notice. Keeping
`GEMINI_MODEL` server-configurable through a strict allowlist is the mitigation;
changing it requires a new measured gate run rather than carrying forward the
Gemini 2.5 results.

## 6. Phase 1 — core editor prototype

Status: completed as `captiondeck_v2 (5).html`, with security debt that must not enter production.

Implemented:

- Video upload and canvas preview.
- Gemini transcription and key rotation.
- Caption text and start/end editing.
- Add, delete, hold-until-next, split, and speech-snap operations.
- Overlay, top-bar, and bottom-bar layouts.
- Font size, foreground color, outline, bold, pill background, and draggable vertical position.
- Safe-zone display, active-caption synchronization, SRT export, and MP4 export.
- Alternative transcription attempts for an individual caption.

Required cleanup before migration:

- Revoke and replace every Gemini key that was placed in `.env`, browser storage, conversation artifacts, or HTML source.
- Remove the hard-coded browser API key from the prototype.
- Treat the prototype as reference code, not the production application.
- Create regression fixtures from the current test video, captions, expected export dimensions, and expected audio duration.

## 6A. UI design system

### 6A.1 Source of truth and visual direction

- Use `Design/DESIGN.md`, `Design/tokens.css`, and `Design/theme-toggle.js` as the visual source of truth. Components consume semantic CSS custom properties only; component code contains no hardcoded hex colors.
- Use a 60/30/10 balance of warm canvas/surfaces, text/borders, and copper accent. Copper marks the current edit, selected cue, focus, or primary action; it is not decorative.
- Keep dark mode as the default resolved appearance for an editor, with the supplied warm light theme available. Depth comes from `canvas`, `surface-1`, `surface-2`, `surface-3`, inset `input`, and low-opacity borders. Do not stack drop shadows or add decorative gradients/glows.
- Use CaptionDeck branding and wording only. Reference screenshots provide layout/behavior, never product identity or copy.

### 6A.2 Theme, type, spacing, and motion

- Provide a three-state `System / Light / Dark` segmented radiogroup. System is the default, follows OS changes live, and stores an explicit choice per browser under `captiondeck-theme`; storage failure falls back to System without breaking navigation.
- Run the tiny theme resolver in `<head>` before first paint and set `<html data-theme>` plus `color-scheme` to prevent a flash and align native controls, caret, and scrollbars. In Next.js, set `suppressHydrationWarning` only on the root `<html>` because the pre-paint script changes its attributes before hydration. If a Content-Security-Policy is introduced, pass the request nonce to this inline script and include it in `script-src`; do not weaken CSP with `unsafe-inline`.
- Place the mode control on the login page, projects dashboard, and editor top bar. UI theme state never enters the project document and never affects preview or exported video frames.
- Use bundled Inter for Latin-only UI chrome with the token scale: caption/meta 11 px, body/control 14 px, h3 18 px, h2 22 px, and h1 28 px. Use weight, size, and semantic text color together; all timestamps use tabular numbers.
- Any interface content that can contain Sinhala—including project titles, cue chips, caption rows, template previews, search/results, warnings, and user-entered labels—uses `var(--font-sinhala)` backed by bundled Noto Sans Sinhala files with Inter as the Latin fallback. Load and verify the required UI weights from application assets; never depend on an installed Sinhala font or remote font URL, and do not allow loading behavior to show empty boxes or cause unacceptable layout shift.
- Use the 4 px spacing grid, radii 6/10/16 px, and nested radius = inner radius + padding.
- Keep motion below 300 ms with the supplied ease-out curve and transform/opacity only. Honor `prefers-reduced-motion` by reducing UI motion to effectively instant without removing state feedback.
- Maintain 40–44 px pointer/touch hit areas. Required states are default, hover, active/selected, focus-visible, disabled, and loading for controls, plus loading, empty, and error for data-bearing screens.
- Use a 2 px focus ring with a 2 px offset. Verified contrast is 7.7–9.7:1 for dark `#DCAF86` and 4.9–5.9:1 for light `#8A5A33` across the supplied surfaces. Never remove the offset: directly against a copper button the ring is only 1.7:1.
- Never rely on color alone. Status, warning, and danger treatments combine a tinted wash with an icon and text.

### 6A.3 Brand assets and metadata

- Show the transparent Cosmetics.lk/CaptionDeck logo on `/login`, the projects dashboard header, and the editor top bar with useful alt text; preserve its aspect ratio and minimum clear space.
- Set the application title to `CaptionDeck — Cosmetics.lk` through Next.js metadata.
- Register the supplied 16/32/48 px browser icons, 180 px Apple touch icon, and 192/512 px high-resolution/PWA icons in application metadata without altering the approved mark.

### 6A.4 Panels, dialogs, and responsive layout

- Treat Captions, Styles, Display, Transitions, and Position as non-modal inspector panels. Opening one does not pause playback, trap focus, or make the timeline/transport inert. Escape and the close button close it and restore focus to its tab; keyboard users can move between the panel, timeline, cue list, transport, and preview controls.
- On the primary desktop Chrome layout, the active sheet-style inspector docks beside the editor workspace so the complete cue track, ruler, playhead, horizontal scrollbar, and transport remain visible and operable. It scrolls internally and never overlays cue chips.
- At narrower desktop/tablet widths below the validated responsive breakpoint, the tab bar becomes horizontally scrollable and the inspector becomes a full-width bottom-docked panel. The editor grid reserves space and pins a compact timeline plus transport immediately above it; the panel must still never cover cue selection. This is graceful narrow-width behavior, not a claim of complete mobile support.
- The video preview remains live, keeps playing/scrubbing, and reflects edits while an inspector is open. Only the panel itself owns its scroll region.
- True dialogs—New Project, delete confirmation, Remove All Captions confirmation, and other blocking decisions—are modal: trap focus, make the background inert, close on Escape when safe, restore invoking focus, and prevent background activation.

### 6A.5 Dependencies, risks, and acceptance

- Build shared token-based Button, IconButton, Input, Tabs, SegmentedControl, Card, Status, Dialog, and InspectorPanel primitives before individual screens.
- Validate the responsive breakpoint with the actual editor, a 9:16 preview, dense timeline fixture, browser zoom at 200%, and both themes; do not choose it from a device label alone.
- Main risks are token drift, a theme flash/hydration mismatch, an inspector covering editing controls, low-contrast cue metadata, and reference-product visual leakage. Static token checks, pre-paint initialization, layout regression tests, and brand review mitigate them.
- Acceptance requires both themes, keyboard-only operation, visible focus, live non-modal panel editing, modal dialog isolation, no hardcoded component hex values, and no UI-theme influence on the canvas/export renderer.

### 6A.6 Explicitly out of scope

- Credits chips, `2x credits`, billing, pricing, or empty billing placeholders for the internal MVP.
- The reference product's `AI Edit` tab, branding, copy, violet palette, red playhead, or overlapping cue-chip layout.
- Claiming full mobile support before a separate mobile interaction and performance pass.
- A `Fast` generation card unless a real measured faster processing mode exists; do not show a disabled or decorative placeholder.

### 6A.7 Open design questions

1. Approve the derived `/login` composition after its first dark/light visual review; no supplied screenshot defines a login screen.
2. Approve the measured narrow-width breakpoint and the bottom-docked inspector behavior after testing the real editor layout.
3. If a genuinely faster transcription path is implemented and measured later, should the Generate panel expose `Normal / Fast` without any credit wording?

## 7. Phase 2 — application foundation and timeline editor

Status: next implementation phase.

### 7.1 Next.js foundation

- Create a Next.js App Router application using TypeScript.
- Load the §6A token stylesheet globally, install the pre-paint theme resolver in the root layout with the scoped hydration/CSP handling defined there, and configure CaptionDeck title/logo/favicon metadata before building feature screens.
- Build screens from the shared accessible primitives and semantic tokens; do not reproduce reference-product colors or one-off component hex values.
- Separate the editor into video player, canvas preview, timeline, caption inspector, style inspector, position inspector, and export modules.
- Provision and connect a real development Supabase project during Phase 2. Authentication, ownership records, quota reservation, transcription jobs, the private temporary-audio bucket, RLS, and migrations are Phase 2 dependencies; do not use a development-only authentication adapter.
- Keep development and future production Supabase projects separate. Commit schema migrations and safe configuration examples, but never project secrets or service-role credentials.
- Put Gemini access behind a server route that requires a verified signed-in session. No Gemini secret may be present in client JavaScript or browser storage.
- Pin package versions and commit the lockfile.

### 7.2 Minimum authentication and quota gate

This access gate is part of Phase 2 and must be completed before enabling the Gemini server route:

- Add a polished branded `/login` page with administrator-created email/password accounts; public sign-up remains disabled. Because none of the supplied screenshots covers login, treat this as a CaptionDeck-derived design requiring the §6A.7 visual review rather than claiming reference parity.
- Use a calm single-purpose layout: logo/CaptionDeck identity, concise sign-in heading, permanently visible email and password labels, correct autocomplete attributes, show/hide-password control, primary Sign in action, and restrained help/recovery text. Put the System/Light/Dark control in the page corner without competing with the form.
- Define inline field validation, submitting/loading, invalid-credential, rate-limit, and network/service-error states. Preserve entered email where safe, move focus to an error summary on failed submission, and never reveal whether an arbitrary email account exists.
- Do not show a sign-up link, credits, billing language, social-login placeholders, or decorative reference-product copy.
- For the MVP, authorized staff create, invite, disable, and reset users through the Supabase Dashboard. Do not build an in-app administrator UI in Phase 2. Document the dashboard procedure and named account owner before acceptance.
- Establish cookie-based sessions and protect the editor plus every transcription endpoint on the server.
- Reject missing or invalid sessions before reading an upload or calling Gemini.
- Add per-user request limits, one active transcription per user, a configurable daily quota, and structured `401`, `403`, `409`, `429`, and provider-failure responses.
- Keep all provider and service-role secrets server-only.
- Add negative tests proving a signed-out request and a forged project ID cannot spend Gemini quota.

Create the minimum Supabase schema in Phase 2 rather than waiting for Phase 5:

- `profiles`: authenticated user identity/display record.
- `projects`: project owner and the minimum caption-document/source-metadata fields required for authorization and autosave.
- `user_usage_daily`: `user_id`, UTC usage date, reserved/completed transcription counts, reserved/completed audio bytes, and update timestamp. Use a composite key on user/date and index the ownership/date lookup.
- `transcription_jobs`: job ID, owner ID, project ID, server-generated audio path, expected and actual audio bytes, status, model, attempt count, lease owner/expiry, error code, and requested/uploaded/started/completed/expiry timestamps.
- Enforce one active job per user with a database constraint or partial unique index over active states such as `reserved`, `uploading`, `queued`, and `processing`; do not rely on a client-side check.
- Reserve quota and create the job in one server-owned database transaction before any signed upload URL is issued. A rejected reservation must not create an object path or consume quota.
- Define a tested job state machine and idempotent terminal transitions so retries cannot double-charge quota or run Gemini twice.

The complete projects dashboard, password-reset experience, and optional retained-export storage remain in Phase 5. Phase 2 already includes real authentication, minimum project persistence, quota/job persistence, and temporary-audio storage.

### 7.3 Caption document model

Use one versioned project document as the source of truth:

```ts
type TimedWord = {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  timingSource: "approximate" | "provider" | "manual";
};

type CaptionCue = {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  words: TimedWord[];
  sourceSentenceId?: string;
  styleOverrideId?: string;
  transitionOverride?: CaptionTransition;
};
```

The editable timeline unit is a rendered `CaptionCue`, matching the word-group blocks in the reference. Transcription may initially return longer sentence segments, but CaptionDeck converts them into Auto/2/3/4/5-word cues. After conversion, users directly edit cue text and timing; regrouping is an explicit operation with an undo record, not an invisible derived display change. The original normalized transcript can be retained as provenance but is not the editable timeline track.

Project-level state must also contain global style, position, safe-zone setting, selected cue, timeline zoom, document version, and whether any cue uses approximate timing. Derived UI state such as the active cue must not be persisted as source data.

Invariants:

- `startMs >= 0`.
- `endMs > startMs`.
- Every manually editable cue has a hard minimum duration of 300 ms. Automatically generated or regrouped cues target at least 600 ms; when the available speech interval is too short, words are merged into a neighboring cue instead of creating stacked near-zero cues.
- Segment times cannot exceed the video duration.
- Words remain inside their parent segment.
- Stable IDs survive reorder, split, merge, undo, and redo.
- Overlap is prevented by default, with an explicit future option if overlapping captions are ever needed.
- Approximate word intervals are distributed within their parent sentence/cue and must be recalculated after text or cue-boundary edits until a user manually adjusts them.

### 7.4 Timeline interface

Implement the reference workflow inside the CaptionDeck editor shell:

- Top bar with back navigation, CaptionDeck logo, editable/project title, undo/redo, System/Light/Dark control, and primary Export action. Omit the reference credits chip.
- A vertical video preview centered on a true black media stage; the surrounding application chrome continues to use tokens. UI theme changes must not tint the footage or caption canvas.
- Timeline toolbar with undo, redo, zoom out, zoom percentage, zoom in, `-30 ms`, `+30 ms`, Add, and selection-dependent Edit/Delete actions.

- Time ruler and draggable playhead.
- Use a 2 px copper `accent` playhead with a visible top handle; never copy the reference's red playhead.
- Horizontal scrolling and zoom controls.
- Caption-cue blocks sized and positioned by duration, numbered visibly (`#11`, `#12`, etc.); the blocks represent actual word groups, not hidden sentence segments. Default chips use `surface-2` plus border; selected chips use `accent-wash` plus a 1 px copper edge and non-color selection affordance.
- Cue chips never overlap or stack on top of one another. Dense/short cues use the true temporal position with a minimum interactive hit target supplied through zoom and horizontal scrolling; truncate preview text with an accessible full label instead of visually widening a chip across its neighbor. The squashed overlapping first cues in the reference are explicitly a defect.
- Cue number, text, and timing metadata must meet contrast in both themes and remain readable in selected, hover, disabled, and approximate-timing states.
- Dragging a block to move a cue.
- Dragging left or right handles to resize timing.
- Enforce the 300 ms hard minimum during drag, numeric edits, import, split, and provider-result normalization; show the blocked boundary instead of silently producing an invalid cue.
- Snapping to the playhead, neighboring captions, detected silence, and video bounds.
- Keyboard and button nudges, initially `-30 ms` and `+30 ms`.
- Add, edit, delete, duplicate, split-at-playhead, and merge-with-next.
- Multi-step undo and redo for every caption or style mutation.
- Selection synchronized among the timeline, caption list, preview, and playhead.
- Auto-scroll that follows playback but temporarily yields when the user manually scrolls.
- Spacebar play/pause and documented editing shortcuts.
- Add previous-cue, play/pause, and next-cue transport controls plus tabular elapsed/total time. Keep transport and cue selection usable while a non-modal inspector is open.
- Use a token-styled horizontal scrollbar that matches `color-scheme`, remains visible at keyboard focus/hover, and has an adequate target. Do not copy the reference's plain white native scrollbar.
- Provide the selection action row for Edit, Text, Split, Duplicate, and Delete without duplicating actions ambiguously when the toolbar is visible.
- The Captions inspector contains `Editor / Generate / Import`. Editor provides caption rows with time range, Unicode text, per-row delete, Add Caption, and Remove All Captions. Remove All requires a modal confirmation and the confirmed batch deletion is one undoable command.
- Generate provides Sinhala/English speech language selection and a single real generation action. Omit `Fast` unless a measured faster path exists, and never show `2x credits`.
- Import exposes Unicode SRT in Phase 2; the Legacy/FM option appears only when Phase 3A is available.

### 7.5 Waveform

- Decode audio once and generate down-sampled waveform peaks in a Web Worker.
- Cache peaks per source-video fingerprint.
- Render peaks on canvas rather than creating thousands of DOM nodes.
- Draw silence regions or speech boundaries used by snapping.
- Keep timeline interaction responsive for a full four-minute video.

### 7.6 Unicode SRT import

- Phase 2 supports Unicode SRT import only, including parse validation, timing normalization, preview, and undo.
- Preserve imported Unicode text exactly except for explicitly previewed newline/timing normalization; never reinterpret plain ASCII as legacy Sinhala in Phase 2.
- Defer legacy FM/4u/NPW typing, paste, and SRT conversion to Phase 3A. Those paths depend on the reviewed `fm2uni()` converter, versioned mapping tables, font catalog aliases, and approved font coverage matrix and therefore cannot ship independently in Phase 2.

### 7.7 Local source, fingerprint, and upload compatibility gate

- Do not upload the source video to Supabase. Keep it as a local `File`/object URL for preview and client-side export, and persist only its fingerprint plus technical metadata with the caption project.
- Because Chrome is the supported browser, store the user-approved `FileSystemFileHandle` in IndexedDB when available. On reopen, request permission once and recover the file without a new picker selection; fall back to the normal picker if the handle is unavailable, permission is denied, or the file moved.
- Never treat an IndexedDB file handle as authorization or as a cloud backup. Clear it when the user removes the local source or deletes the project.
- Define fingerprint version `v1` from file size, `lastModified`, duration, dimensions, detected codecs, and SHA-256 over labeled samples from the first, middle, and final 1 MiB of the file. For files smaller than the sample window, hash the available bytes once. Do not hash the complete large video during normal selection.
- Use the sampled fingerprint only to detect likely source mismatch. It is not a cryptographic proof of file identity; an explicit replace-source workflow must revalidate captions against the replacement.
- Enforce the four-minute duration limit. Set any additional local file-size safety limit only from Phase 0 browser memory/export stress results, not from Supabase's per-object upload limit.
- Probe the actual video and audio codecs, dimensions, rotation, duration, and browser decodability rather than trusting the extension or MIME type.
- Accept the production baseline MP4/H.264/AAC when decoding and export preflight both pass.
- Reject unsupported HEVC `.mov` or incompatible audio before project creation, with a clear message and conversion instructions. Server-side conversion is a future enhancement, not an implicit MVP promise.
- Permit audio passthrough only when the codec is compatible with MP4 output. Otherwise require a supported transcode path or stop before editing/export rather than producing a silent or corrupt file.
- For transcription, extract 16 kHz mono audio in the browser and upload only that temporary audio object to a private processing bucket. A four-minute 16-bit PCM stream is expected to be approximately 7.7 MB; enforce an audio-object maximum below 50 MB and fail before upload if extraction exceeds it.
- The browser must first call a protected reservation endpoint. That endpoint atomically checks the daily quota, storage budget, project ownership, and one-active-job constraint; creates the `transcription_jobs` row; derives the immutable path `user_id/project_id/job_id/audio`; and only then returns a signed upload token for that exact path.
- The client may submit a job ID after upload but never a storage path. The server reloads the job, owner, and canonical path from the database, verifies the uploaded object size/type, and only then queues Gemini.
- Ordinary browser credentials receive no direct list/read/write permission for the processing bucket. Signed upload capability is job-scoped; the protected Vercel executor and cleanup Edge Function read/delete objects with server-only credentials.
- Keep direct compressed-audio submission as a future simplification only if the Phase 0 spike proves the encoded size, browser encoding support, and deployed Vercel request-body limit. It is not the baseline architecture.
- Delete temporary audio immediately after the transcription job reaches a terminal state, with scheduled cleanup as a backstop.

### 7.8 Transcription execution and result delivery

The Phase 2 baseline executor is one protected Vercel Node function using Fluid Compute. It is not a detached background task:

1. After the signed audio upload, the browser calls a protected finalize/run endpoint with only the job ID.
2. The endpoint verifies the session, job/project ownership, canonical object path, object size/type, quota reservation, and `uploaded` state.
3. In one atomic claim, it changes the job to `processing`, increments `attempt_count`, and records a unique lease owner plus lease expiry. A unique/conditional update prevents two workers from claiming the same job.
4. The function downloads the temporary audio from private Storage, calls Gemini, validates/normalizes the response, writes the caption result and model metadata, changes the job to `completed`, deletes the audio, and only then returns success.
5. The HTTP response remains open until the job reaches a terminal state; no work is expected to continue after the response is sent.

Editor result delivery uses polling as the reliable baseline:

- Poll the authenticated job-status endpoint every two seconds while visible, then back off to a maximum of ten seconds. Stop on terminal state and resume polling when the project is reopened.
- A successful run response may update the UI immediately, but the persisted job/result remains authoritative if the connection drops.
- Supabase Realtime may be added later as an optimization; polling must remain as the recovery path.

Timeout and retry behavior:

- Set separate provider timeouts below the verified platform limit and persist a sanitized timeout/failure code whenever the function still has time to do so.
- Supabase Cron runs a database recovery function every five minutes. It finds expired `processing` leases, changes them to `timed_out`, records the attempt, and releases the active-job constraint without deleting the project.
- Platform termination may prevent the worker from writing its own failure; lease recovery is therefore mandatory.
- Allow at most one user-initiated retry using the existing uploaded audio when it still exists and has not expired. The retry receives a new lease/attempt but must not reserve or charge the same daily quota twice.
- After the retry limit or audio expiry, mark the job `failed`, delete any audio, and ask the user to start a new transcription.
- Never expose raw provider responses, secrets, private object paths, or internal stack traces through the polling endpoint.

### 7.9 Phase 2 acceptance criteria

- A user can correct all caption timings without typing numeric timestamps.
- Drag, resize, zoom, scroll, and playhead movement remain smooth on the four-minute maximum fixture.
- Undo and redo restore exact caption text and timing.
- No edit produces negative, zero-length, out-of-range, or accidental overlapping captions.
- Provider responses, SRT imports, splits, and regrouping cannot create cues shorter than 300 ms; auto-generated cues target 600 ms or merge with a neighbor.
- Preview timing and exported MP4 timing match within one output video frame.
- Existing Phase 1 transcription, safe zone, SRT, and MP4 capabilities still pass regression tests.
- Signed-out users cannot open the editor or call the Gemini route, and authenticated users are rate/quota limited.
- No signed audio upload URL is issued until quota and the one-active-job rule are reserved atomically.
- User A cannot reserve, finalize, transcribe, read, or delete a job or audio object belonging to User B, even by submitting User B's job ID or object path.
- Unicode SRT fixtures import without silent text loss. Legacy/FM SRT import is not exposed until Phase 3A passes its converter, catalog, and coverage gates.
- Unsupported HEVC or audio-codec fixtures are rejected before editing with an actionable explanation.
- The deployed four-minute execution spike satisfies the 240-second p95 gate before the Vercel executor is accepted.
- Closing/reloading the editor during processing recovers status/result through polling, an expired lease becomes `timed_out` within the five-minute recovery interval, and a retry cannot double-charge quota or execute twice.
- The editor shell, timeline, toolbar, transport, action row, captions inspector, destructive confirmations, empty/loading/error states, and selected cue pass dark/light visual review and keyboard-only operation.
- Opening any non-modal inspector keeps playback, scrubbing, cue selection, and timeline transport usable; it never covers the cue track. True dialogs trap focus and restore it on close.
- Dense cue fixtures never render overlapping chips. Zoom/scroll exposes usable hit targets, cue numbers meet contrast, and Remove All Captions requires confirmation then undoes in one step.

## 8. Phase 3 — styles, display effects, transitions, and positioning

### 8.1 Style architecture

The persistent editor tab bar contains `Captions`, `Styles`, `Display`, `Transitions`, and `Position`; `AI Edit` is not included. Each tab opens the non-modal inspector behavior defined by §6A.4, with a drag affordance/handle where resizing is supported, a clear panel title, close button, internal scroll region, and full keyboard access without disabling timeline or transport.

Separate the four reference sub-tabs so their meanings are not conflated:

- `Templates`: complete curated combinations of typography, highlight behavior, background, position, word grouping, and transition.
- `Styles`: manual visual controls for fill, outline, shadow, box/pill, spacing, and per-cue overrides.
- `Fonts`: separate Sinhala and Latin font selectors, with Unicode/legacy encoding labels, verified coverage, weight/italic support, fallback behavior, and preview selection.
- `Presets`: user-saved configurations created from the current settings. Built-in templates remain immutable; presets are named, duplicable, and deletable by their owner.

Phase 3 adds the `caption_presets` migration before this tab ships. Each row is user-owned and stores a name plus versioned preset document; no team-sharing model is implied.

Store global settings plus optional per-cue overrides. Selecting a template copies its values into the editable project configuration rather than modifying the shared template.

Start with a small curated set inspired by the reference screenshots:

- Clean white with black outline.
- Green spoken-word highlight.
- Orange/red emphasis.
- Cyan boxed emphasis.
- Gold block.
- Cursive mixed-language style, only if the chosen fonts fully support Sinhala glyphs.

Represent these as live token-based preview cards named for CaptionDeck rather than copying reference-product copy. Include a clear None/default card and preview the actual current Sinhala/English sample with the selected font pairing where practical.

The initial footage-caption colors—white with black outline, green highlight, orange emphasis, cyan box, and gold block—are proposals, not approved UI tokens. Test them on representative bright, dark, skin-tone, and product-shelf frames with Inter plus FMAbhaya at verified weight `400`; adjust the caption-style tokens if readability or brand review fails.

Every preset must define fallbacks for unsupported Sinhala weights or glyphs. A legacy-font fallback is never applied silently because a different design in the middle of a word is visible.

The font catalog is data-driven. Every bundled entry records `id`, display name, `clipboardFamilyNames`, normalized asset path, SHA-256 file hash, proposed design family, `encoding` (`unicode`, `fm`, or `latin`), supported weights/styles, key-level coverage, verification status, fallback ID, exclusion reason where applicable, and the recorded licensing status. `clipboardFamilyNames` contains reviewed CSS/HTML aliases such as spaced, unspaced, and approved `4u-` variants; normalize surrounding quotes, whitespace, case, and the CSS fallback list before exact alias matching, but never use fuzzy matching. File hashes identify exact binaries and cache entries; design families group duplicate or renamed designs in the picker.

The initial catalog policy is:

- `FMAbhaya`: `encoding: "fm"`; the only legacy Sinhala font allowed to ship initially. Its consonants, independent vowels, vowel signs/kombuva forms, rakaransaya, yansaya, reph, conjuncts, and hard cases are verified against Word and a Unicode reference.
- `FMMalithi`: `encoding: "fm"`; QA-only. Record consonant coverage as verified, but do not expose it to production users until vowel-sign, conjunct, and hard-case visual checks pass.
- Other FM/4u/NPW files: hidden/QA-only until their individual coverage matrix and visual checks pass. Do not infer verification from a matching name or apparent shared layout.
- `Noto Sans Sinhala`: bundled `encoding: "unicode"` UI font for every interface surface that may contain Sinhala. Add a font-inventory/license row containing the exact bundled files and weights, SHA-256 hashes, upstream source/version, copyright notice, and SIL Open Font License 1.1; ship the corresponding license text/attribution with third-party notices. Verification must cover UI Sinhala glyphs, shaping, and the §12 golden frames without installed-font fallback.
- `Inter`: bundled `encoding: "latin"` companion and default for English, digits, and punctuation. Verify the shipped weights plus digit/punctuation coverage and compare weight and x-height with FMAbhaya before release. Poppins may be evaluated later as an optional brand alternative.

The inventory currently contains 57 font files and 49 distinct SHA-256 binaries. The previously estimated 38 visual design families is a proposed grouping pending team approval, not a verified count, and the test-page picker contains only 29 fonts; none of those counts implies coverage approval.

### 8.2 Text controls

- Present these controls in the `Styles` inspector's `Styles` and `Fonts` sub-tabs, with a live preview and explicit global versus selected-cue scope.
- Font family with a Sinhala-safe allowlist and visible Unicode/legacy status.
- Font size, weight, italic where supported, letter spacing, line height, and alignment.
- Text fill, outline color and width, shadow color/blur/offset.
- Background box or pill with color, opacity, padding, and corner radius.
- Maximum line width and line wrapping.
- Global apply and per-caption override/reset.

Do not allow arbitrary remote font URLs. Load bundled files by asset URL through the `FontFace` API on first selection and cache the load promise/result by font ID plus file hash. Never rely on an installed-font family name, and never preload the full legacy library. Preview and export remain unavailable for that font until loading succeeds; a load failure keeps Unicode text intact and offers an explicit verified fallback.

Initial legacy-weight policy: FMAbhaya and every other single-file FM font render only at their verified native `400` weight. Disable bold/weight controls while a legacy FM font is selected, render its Inter companion runs at `400`, and reject CSS/browser synthetic bold in both preview and export. A real additional-weight binary may be enabled later only as a separate hashed catalog asset after full coverage, alignment, and preview/export visual verification.

Unicode remains the only caption/document/SRT representation. During layout preparation, split each line into script runs: Sinhala runs are converted to FM key codes and drawn with the selected verified FM font, while English, digits, whitespace, and punctuation are measured and drawn with bundled Inter. This is mandatory because FM punctuation keys draw Sinhala glyphs. Wrapping, editing, search, highlighting, timing, undo/redo, persistence, and SRT export continue to operate on Unicode grapheme clusters.

Convert and measure only when caption text or a layout-affecting value changes, never on each video frame. Cache Unicode run boundaries, converted FM runs, measured widths, line breaks, and missing-key results using the caption text, font ID/hash, font size/style, letter spacing, outline metrics, and wrap width as inputs. A font, text, or relevant style change invalidates the affected entry; playback frames only draw the prepared runs.

The converter must preserve and report unsupported input rather than dropping it. The currently unresolved Unicode mappings are `ඊ ඌ ඍ ඎ ඏ ඐ ඖ ඕ ඤ ඦ ඬ ඟ`; show a cue-level warning containing the exact characters. `ඊ` and `ඕ` are common letters and are release blockers: discover and visually verify their FMAbhaya keys against Word and the Unicode reference before Phase 3A can ship. If either has no valid FMAbhaya representation, the legacy-font feature remains QA-only rather than claiming production coverage. For any other unresolved character, require the user either to edit the caption/select a verified font or explicitly render the complete affected word with an approved bundled Unicode Sinhala fallback; preview the style change and block export until a choice is confirmed. Before drawing, compare every required FM key with the selected font's verified coverage. If a key is missing, warn and offer FMAbhaya only when both entries have a coverage-qualified compatible layout; require confirmation before changing the affected run/font.

### 8.3 Word display and highlighting

- The `Display` inspector shows highlight color swatches, `Solid / Gradient` mode, caption word count `Auto / 2 / 3 / 4 / 5`, and active-word box controls. Swatches include text/icon selection state and accessible names; they never rely on color alone.
- Display captions in groups of Auto, 2, 3, 4, or 5 words.
- Use proportional timing derived from the sentence/cue interval as the default highlight timing source and show an `Approximate word timing` label in the editor.
- Use provider word timing only when it passes the same ground-truth transcription gate as the selected production model; allow manual word-boundary correction.
- Highlight the currently spoken word using its `startMs` and `endMs`.
- Support solid highlight color first; add gradients only after export parity is proven.
- Support the reference's active-word box highlight: configurable fill color, text color, opacity, padding, and corner radius around only the active word.
- Preserve Sinhala grapheme clusters when measuring, wrapping, and highlighting text.
- Keep the selected word grouping as editable timeline cues; changing grouping is an undoable document transformation.

### 8.4 Transitions

Initial transition set:

- None.
- Soft rise.
- Fade.
- Pop/scale.
- Slide up.

Controls:

- Entrance duration.
- Preview cards render a short `Hello`/Sinhala sample for None, Soft rise, Fade, Pop/scale, and Slide up without copying reference-product typography or wording as product copy.
- Animation speed slider from `0.5x` to `2x`, with current numeric value, a labeled `1x` tick, Reset action, keyboard increments, and a `Caption entrances` group label.
- Apply globally or override per caption.
- Reduced-motion preview option for accessibility; exported output still follows the selected effect.

Transitions should affect caption graphics only, never the source video frames.

### 8.5 Positioning

- The `Position` inspector contains a small caption-placement preview, Top/Center/Bottom preset controls, X/Y sliders, and live percentage values.
- Top, center, and bottom presets.
- Default new projects to the lower safe zone, not center, so captions are less likely to cover the speaker's face.
- X and Y sliders using normalized coordinates so settings work at different resolutions.
- Direct dragging in the video preview.
- Safe-zone boundaries and optional snap-to-safe-zone behavior.
- Clamp the complete caption box inside the output frame unless the user explicitly disables the clamp.

### 8.6 Phase 3 acceptance criteria

- Sinhala, English, and mixed lines render without broken shaping or split characters.
- Every style, highlight, position, and transition looks equivalent in preview and MP4 export.
- Changing word grouping never changes transcript token order or text. Provider/manual word timestamps remain unchanged; approximate word timestamps are intentionally recalculated inside the new cue boundaries and remain labeled `approximate`.
- Global styles and per-caption overrides can be reset predictably.
- Safe-zone warnings work at 9:16, 1:1, and 16:9 output ratios.
- Approximate timing is visibly identified, and active-word color plus box highlighting match between preview and export.
- Captions, Styles, Display, Transitions, and Position inspectors follow the same non-modal shell, keep timeline/transport/cue selection usable, close with Escape/button, and never cover cue chips at supported widths.
- Every panel and nested tab has complete keyboard/focus order, required component/data states, and dark/light visual regression coverage.
- The proposed white/green/orange/cyan/gold footage styles pass real-frame readability review with Inter and FMAbhaya at weight `400`; unverified values remain labeled experimental and cannot become immutable built-in presets.
- Legacy-font weight controls remain disabled at `400`, and no panel applies a font/glyph fallback silently.

## 8A. Phase 3A — FM/4u legacy Sinhala font support

This phase extends Phase 3 after the Unicode renderer and preview/export parity are stable. It does not change the canonical caption format: legacy conversion is a transient adapter for canvas drawing and explicitly selected typing, paste, or import input.

### 8A.1 Scope and invariants

- Port the tested mapping behavior from `fm_font_test.html`, keeping the `CONS`, `IND`, `SIGN`, and `PRE` tables as one reviewed source of truth for `uni2fm()`/`fm2uni()` behavior.
- Keep Unicode in editor state, database documents, autosave, history, wrapping, highlighting, search, copy, and SRT export. Never persist converted FM key strings as caption text.
- Produce cached render runs containing the original Unicode span, script/encoding, drawing text, font ID/hash, width, and any unmapped or uncovered keys.
- Draw Sinhala runs with the selected FM font and all Latin, digit, and punctuation runs with bundled Inter. Preserve visual ordering and grapheme boundaries in mixed Sinhala/English lines.
- Surface every unsupported Unicode character and every missing font key. Never silently drop, replace, auto-convert, or auto-fallback content.
- Support an explicit `Legacy FM typing` input mode while keeping the caption document Unicode. The selected source layout is visible at all times; normal Unicode/English typing remains the default.

### 8A.2 Converter and renderer tasks

1. Extract the verified mapping tables and conversion rules into a pure, versioned converter module with deterministic Unicode input/output and structured warnings.
2. Normalize Sinhala grapheme sequences before conversion without altering the stored user text; document any canonical-equivalence behavior.
3. Split mixed captions into Sinhala and non-Sinhala runs before FM conversion. Keep punctuation with the Inter run even when it touches Sinhala text.
4. Prepare line wrapping and active-word geometry from Unicode grapheme data, then associate the cached FM/Inter drawing runs with those positions.
5. Keep plain overlay marks as the default. Add a pre-joined key only after a Word/Unicode-reference visual comparison proves that overlay marks overlap or render incorrectly. Track each approved exception in the mapping data; examples requiring review include `ï = ම්`, `õ = ව්`, `ú = වි`, `ñ = මි`, `Í = රී`, `Ó = ථි`, and `Ü = ට්`.
6. Share the same prepared-run model between live preview and export so the two paths cannot choose different mappings, fonts, line breaks, or fallbacks.
7. Resolve and visually approve FMAbhaya mappings for common letters `ඊ` and `ඕ`; keep Phase 3A out of production if either cannot render correctly. Treat the other unresolved characters through warning plus explicit whole-word Unicode fallback or correction, never partial silent substitution.

### 8A.3 Font inventory and coverage matrix

- Generate an inventory row for every bundled file containing normalized path, SHA-256 hash, proposed design family, encoding, and licensing record. Exact duplicate hashes share one binary/cache entry but retain aliases only when the product needs them.
- Treat the 38-design estimate as proposed pending team approval. The 57 files, 49 distinct hashes, 38 proposed designs, and 29 test-picker entries describe different things and must remain separate in reports.
- Record coverage at the actual FM key level and summarize it by consonants, independent vowels, vowel signs/kombuva, rakaransaya/yansaya/reph, conjuncts, hard cases, digits, and punctuation.
- Mark FMAbhaya production-approved only while its recorded file hash matches the fully verified binary. It is the initial shipping font and the only initial missing-key fallback.
- Keep FMMalithi QA-only: consonants and a paste flow have evidence, but vowel signs, conjuncts, and hard cases still require visual approval.
- Keep every other FM/4u/NPW font hidden until its exact binary passes the full visual matrix. Apparent shared key layouts and renamed copies are useful for grouping, not proof of glyph coverage.
- Exclude Araliya Spot, Warp, Shatter, Madu Cactus, `ice`, the known incomplete Anurada/Gayani/MANEL/Nadeesha/Ananda UltraBold binaries, and any other font that fails coverage. A later exact binary may be reconsidered only through the complete QA gate.

### 8A.4 Loading, caching, and latency budget

- Bundle approved files with the application and load a font on first selection through `FontFace`; cache its promise and loaded face by catalog ID plus SHA-256. Do not probe installed fonts and do not preload all files.
- Show a deterministic loading/error state. Do not render or export a frame under the wrong font while a requested face is pending.
- Run conversion and width measurement once per caption/layout change and cache the result. Playback and scrubbing reuse prepared runs rather than running conversion or `measureText()` per frame.
- Benchmark and report converter time, run splitting, width measurement, cold first-font load, warm cache hit, and cached frame draw separately on the supported desktop/mobile test devices.
- Define the worst-case legacy caption fixture as 200 Unicode code points, no more than 100 grapheme clusters, up to 50 alternating Sinhala/Latin runs, and two rendered lines after wrapping. Enforce that same limit in the editor with an actionable validation message rather than silently truncating text.
- Measure both supported playback rates: 30 fps (33.3 ms frame interval) and 60 fps (16.7 ms). Conversion plus measurement for the worst-case fixture has a p95 of at most 5 ms because it runs only after an invalidating edit. Compared with the same cached caption drawn using the normal Unicode path, cached legacy drawing may add at most 3.3 ms at 30 fps and 1.7 ms at 60 fps (10% of the relevant interval). Total canvas work must remain at or below 26.7 ms at 30 fps and 13.3 ms at 60 fps (80%). Cold font load is reported separately because it depends on device/storage, but it must not freeze playback and must complete or fail visibly before export.
- Lazy loading keeps the initial JavaScript/font transfer unchanged except for catalog metadata; production assets include only fonts approved to ship.

### 8A.5 Typing, paste, and import behavior

Implement the legacy input flows deferred by §7.6 using the Phase 3A catalog and `fm2uni()` mapping:

- In explicit `Legacy FM typing` mode, collect legacy keystrokes in a transient composition buffer at the caret, apply longest-match conversion, and show a live Unicode preview. Commit only Unicode on a delimiter, explicit commit, mode switch, or focus change; make the complete commit one undoable edit. Backspace edits the uncommitted buffer. Unknown sequences remain visible with a warning and cannot be committed until corrected or explicitly inserted as literal English after switching modes.
- Display the active source layout and a clear mode toggle/keyboard shortcut. Mode state may be remembered as a user preference, but must never change the caption document encoding or reinterpret existing Unicode text.
- Clipboard HTML with a recognized `clipboardFamilyNames` alias may classify and convert only the matching runs; inspect each CSS `font-family` list in order and use the first exact normalized catalog alias. Show the proposed Unicode result before commit; an unknown family follows the ambiguous plain-ASCII flow.
- Plain ASCII is never converted silently. Present per-word `FM`/`English` guesses, allow every guess to be toggled, and require explicit confirmation. Treat the prototype heuristic only as a starting point; cases such as capitalized `Pkao` are known false-English guesses.
- Imported SRT requires an explicit `Unicode` or `Legacy/FM` choice and preview. Record the selected source font/version when legacy conversion is chosen.
- Preserve the original imported/pasted payload and the user's classification decisions until the edit is accepted or cancelled so conversion can be audited or retried.

### 8A.6 Dependencies and release gates

- Phase 3 Unicode layout, grapheme-safe wrapping/highlighting, and shared preview/export renderer must pass before integrating legacy drawing.
- The font inventory and per-binary coverage matrix must exist before any legacy font is exposed in production.
- FMAbhaya keys for `ඊ` and `ඕ` must be found and visually approved before production release; warning-only behavior is not sufficient for these common letters.
- Team permission to bundle the font files is recorded as confirmed on 2026-10-03. Preserve that written confirmation and the exact approved hashes in the release record; a changed or newly added binary requires a new permission/coverage record.
- FMAbhaya's exact binary and bundled Inter must pass cold-load, coverage, mixed-run, golden-frame, preview/export, and performance gates before initial shipping.
- FMMalithi and all additional designs remain QA-only regardless of filename until their exact binaries pass the full matrix.

### 8A.7 Risks and mitigations

- **Wrong glyph despite round-trip success:** self-consistent mappings can still be visually wrong. Require Word and Unicode-reference comparison for every set and golden sentence.
- **Mixed-font visual discontinuity:** Inter or FMAbhaya fallback can differ in weight/x-height. Verify pairings and warn before fallback; never change fonts silently.
- **Overlapping marks:** test `ණි`, `රු`, `ඩි`, and every consonant-plus-mark combination; add only visually justified pre-joined exceptions.
- **Duplicate/corrupt font metadata:** identify binaries by hash and use curated catalog names rather than embedded or installed family names.
- **False legacy detection:** keep guesses reversible and require explicit user confirmation.
- **Ambiguous live input:** legacy typing is an explicit visible mode with a transient buffer; it never reinterprets previously stored text or guesses whether normal English keystrokes were intended.
- **Frame-time regression:** cache conversion/layout work outside the playback loop and enforce the measured p95 budgets above.

### 8A.8 Acceptance criteria

- FMAbhaya renders all approved test sets and ten golden Unicode sentences equivalently to the team-approved Word/Unicode references in preview and exported frames.
- Mixed Sinhala/English/digit/punctuation captions use FMAbhaya plus Inter runs with correct order, wrapping, alignment, highlighting, and no Sinhala substitution for Latin punctuation.
- Editing, persistence, undo/redo, wrapping, highlighting, copy, and SRT export contain the original Unicode text; no FM key strings leak into stored/exported captions.
- Every character without a verified mapping and every key absent from font coverage creates a visible, actionable warning and remains present in the Unicode caption.
- `ඊ` and `ඕ` have verified FMAbhaya mappings and pass Word/Unicode-reference golden frames; otherwise Phase 3A remains QA-only. Other unresolved characters require correction or an explicitly confirmed whole-word Unicode fallback before export.
- FMAbhaya fallback is offered only for coverage-qualified fonts and only after a warning; it is never automatic. FMMalithi and unverified fonts cannot be selected in production.
- Fonts load only on first use from bundled assets, cache by ID/hash, and never depend on installed names. Loading/error state prevents incorrect preview/export.
- Converter/layout and cached drawing meet the §8A.4 latency gates, with the benchmark report committed alongside the implementation evidence.
- Paste/import never silently converts ambiguous ASCII and requires the Phase 3A preview-confirm flow deferred by §7.6.
- Explicit legacy typing converts a transient FM buffer to Unicode as one undoable commit, handles backspace/mode changes safely, and never stores FM key strings.

### 8A.9 Out of scope

- Storing FM/4u/NPW key strings in project documents or exporting them in SRT.
- Claiming automatic, certain detection of plain-ASCII Sinhala.
- Shipping all 57 files, all 49 binaries, or all 38 proposed design families in the first release.
- Shipping FMMalithi before its remaining visual QA, or repairing incomplete/decorative/corrupt font files.
- Silent glyph substitution, silent FMAbhaya fallback, or use of locally installed fonts.
- Browser-synthesized bold/italic for legacy fonts; only separately bundled and fully verified real style binaries may be added later.
- Creating a general-purpose legacy-font editor or guaranteeing compatibility with unknown legacy layouts.

### 8A.10 Open questions

1. Does the team approve the proposed 38 design-family grouping and the user-facing family names after hashes/visual duplicates are reviewed?
2. After FMAbhaya ships, which non-decorative families should be prioritized after FMMalithi for full visual verification?
3. Should Poppins later be added as an optional branded Latin companion, or should Inter remain the sole Latin font for the first release?

## 9. Phase 4 — transcription hardening and secure processing

- Harden the authenticated Vercel finalize/run executor introduced in Phase 2; do not create a second processor or rely on work continuing after an HTTP response.
- Validate MIME type, duration, file size, and ownership before processing.
- Add explicit timeout, cancellation, retry, quota, and structured error handling.
- Redesign the per-caption alternative-reading experiment before carrying it forward. Send the target cue plus at least two seconds of surrounding audio on each side where available, adjacent transcript context, and the glossary. Never auto-replace text; show alternatives as uncertain suggestions.
- Measure alternatives against the ground-truth fixture. Keep the feature only if it improves median character error rate over the full-clip result; otherwise remove it from production rather than presenting unstable guesses.
- Preserve both segment and word timing in the normalized result.
- Show transcription confidence or uncertainty when the provider supplies usable evidence; do not invent confidence values.
- Keep manual editing as the final authority because the opening seconds of the current fixture are known to vary across model runs.
- Record model identifier and transcription settings with the project for reproducibility.
- Never log API keys, full access tokens, or raw private video URLs.

Transcription release gate:

- Require the deployed Phase 0 execution spike to pass: every four-minute run completes, Vercel Function p95 is no more than 240 seconds under the verified 300-second Fluid Compute ceiling, and no run loses its terminal database state.
- Compare five independent runs against a human-approved mixed Sinhala/English ground-truth transcript.
- Normalize whitespace and Unicode consistently, then report character error rate (CER), word error rate (WER), and exact spelling accuracy for glossary/brand terms.
- Align normalized generated cues to the human-approved cues and score start and end boundaries separately from text. At least 95% of matched boundaries must be within `±150 ms`, and no caption may end more than 150 ms before its human-marked end on the golden fixture. Report unmatched, merged, and split cues rather than dropping them from the timing score.
- Initial acceptance threshold: median normalized CER no greater than 15%, worst-run CER no greater than 25%, and 100% exact match for the fixture's required glossary terms.
- Store all five text/timing scores and model/settings metadata. A single unusually good run is not release evidence.
- If the threshold is not met, keep transcription labeled as draft and require manual review; do not weaken the score silently.

The production path uses direct private upload of extracted audio rather than passing the source video or a large request body through a normal Vercel action. Phase 0 must confirm actual extracted-audio size and end-to-end processing time before release.

## 10. Phase 5 — complete account experience, projects, and storage

### 10.1 Login experience

Extend the minimum Phase 2 access gate into a complete account experience with:

- Email and password sign-in.
- Password reset.
- Clear loading, validation, invalid-credential, and network-error states.
- Optional email magic link only if the team later wants passwordless access; do not show it as a placeholder before that decision.
- Redirect to the projects dashboard after a verified session is established.
- Sign-out from the application header.
- Preserve the §7.2 derived branded composition: CaptionDeck/Cosmetics.lk logo, correctly labeled form, theme control in the corner, visible focus, restrained recovery action, and no public sign-up or credit/billing UI. Dark and light versions require explicit design approval because there is no reference login screenshot.

Public sign-up should be disabled for an internal Cosmetics.lk tool unless self-registration is explicitly required. For the MVP, the named administrator creates/invites users, disables access, and initiates password recovery from the Supabase Dashboard using a documented checklist. An in-app administrator console is explicitly out of scope.

### 10.2 Session implementation

- Use Supabase Auth with the current SSR package recommended by Supabase for Next.js cookie-based sessions.
- Protect project and editor routes on the server as well as in the client UI.
- Use the public/publishable Supabase key in the browser; keep service-role and other secret keys server-only.
- Do not use user-editable metadata for authorization.
- Do not cache authenticated responses that can set or refresh session cookies.

### 10.3 Projects dashboard

Match the useful behavior shown in the reference using CaptionDeck branding and §6A tokens:

- Header with CaptionDeck/Cosmetics.lk logo, `Projects` title plus accessible count, System/Light/Dark control, and account avatar/menu. Do not render credits or billing placeholders.
- New Project card with default/hover/focus/active/loading states and a meaningful empty dashboard composition.
- Modal local-video New Project dialog with focus trap/restoration, video validation badge such as `1080×1920`, thumbnail preview and Play/Pause control, detected duration/codec/source fingerprint, editable project name, inline errors, and Cancel/Create actions. Clearly state that the original video remains on this device and is not uploaded.
- Project cards with thumbnail, title, modified time, duration, and status.
- Open, rename, duplicate, and delete actions.
- Confirmation before deletion, focus-safe destructive dialog behavior, and clear behavior for deleting associated storage objects.
- Autosave indicator inside the editor.
- Source state on every card: `Local source attached` for the current browser session or `Select original video to preview/export`. Temporary cloud media may separately show `Processing`, `Expires soon`, or `Expired`.

Credits and billing are out of scope for the internal MVP.

### 10.4 Data model

Complete the ownership-based model begun in Phase 2:

- `profiles`: one row per authenticated user for display information only.
- `projects`: owner ID, title, source fingerprint and technical metadata, caption/style document as `jsonb`, document version, timestamps, and processing status. It must not contain a cloud source-video path.
- `user_usage_daily`: owner ID plus UTC date, reserved/completed transcription counts, reserved/completed audio bytes, and timestamps. Quota mutations are server-only and atomic.
- `transcription_jobs`: job ID, owner/project foreign keys, canonical audio path and byte counts, state, selected model, attempt count, lease owner/expiry, error code, expiry, result reference, and lifecycle timestamps. Users may read their own sanitized status/result; only trusted server code may reserve quota, claim leases, or mutate job state.
- `caption_presets`: owner ID, name, versioned preset document, and timestamps. Preset names are unique per user, and RLS restricts every operation to the owner.
- `project_exports`: project ID, owner ID, output path, format, status, failure message, and timestamps, only if exported files are retained.

For videos under four minutes, storing the editable caption document as versioned `jsonb` keeps autosave atomic and avoids hundreds of small row updates. Add optimistic concurrency using the document version so an old browser tab cannot silently overwrite newer edits.

Database requirements:

- Enable Row Level Security on every exposed table.
- Grant only the operations each role requires.
- Give authenticated users access only to rows where the indexed `user_id` matches `(select auth.uid())`.
- Give update policies both `USING` and `WITH CHECK` ownership predicates.
- Index every foreign key and every ownership/filter column used by policies.
- Add the partial unique/indexing strategy required for one active transcription job per user and fast expiry cleanup.
- Keep quota counters and privileged job transitions inaccessible to direct browser writes even when users may read their own job state.
- Use migrations committed to the repository and test both permitted and forbidden access.

### 10.5 Storage

- Do not create a source-video bucket. Source video bytes remain on the user's device and are used directly for preview and client-side export.
- Use a private temporary-processing bucket only for extracted audio and short-lived derived assets, organized by `user_id/project_id/job_id/...`.
- Use a separate private exports bucket only if optional cloud retention of rendered files is later enabled; normal client-side downloads do not enter Supabase Storage.
- Enforce ownership with Storage RLS for select, insert, update, and delete as required.
- Remember that overwrite/upsert requires select and update permissions in addition to insert.
- Use the Storage API to create and delete objects; do not mutate storage metadata tables directly.
- Prefer signed, short-lived access when a server process needs a private object.

Storage-capacity controls:

- Source videos have no Supabase upload cap because they are never uploaded. Browser compatibility, the four-minute duration rule, and measured local memory limits still apply.
- Cap temporary extracted-audio objects below 50 MB; the expected four-minute PCM fixture is approximately 7.7 MB.
- Record every temporary object size and track active processing/export bytes before issuing an upload.
- Configure an application storage budget below the provider quota, block reservations before the budget is exhausted, and send an email alert at 80% to addresses configured in a server-only `ADMIN_ALERT_EMAILS` setting through the selected transactional-email provider. Deduplicate alerts until usage falls below the recovery threshold.
- Upload extracted audio directly to private Storage rather than proxying it or the source video through a normal Vercel request.
- Treat provider free-tier capacity and idle-pausing behavior as development constraints, not a production availability guarantee; reassess the plan before production launch.

### 10.6 Three-day media retention

- Source videos are never stored in Supabase and therefore have no server-side retention event. On reopen, CaptionDeck first restores the IndexedDB file handle and requests permission; the user uses the picker only when that handle is missing, denied, moved, or unsupported.
- Temporary extracted audio is deleted immediately after transcription succeeds, fails, or is cancelled. Set abandoned-job/object expiry to 23 hours after reservation and run cleanup hourly, producing a nominal maximum lifetime of 24 hours. Alert operators if an object crosses 24 hours rather than claiming the guarantee when the scheduler is unhealthy.
- Generated thumbnails and optional cloud-retained exports expire 72 hours after creation. A normal client-side downloaded export is not stored by CaptionDeck.
- Caption text, word/cue timing, styles, project metadata, transcription provenance, and audit data remain until the user deletes the project.
- Supabase Cron/`pg_cron`, not Vercel Cron, schedules cleanup hourly. It invokes a small secured Supabase Edge Function through `pg_net`; endpoint credentials are stored in Supabase Vault rather than embedded in migration SQL..
- The cleanup Edge Function processes a bounded batch within the Supabase free-function limit, deletes objects through the Storage API, records completion/failure, releases reserved quota as appropriate, clears object paths, and changes media/job state to `expired`. It persists a cursor and lets the next hourly run continue when more rows remain.
- The cleanup function uses a server-only privileged credential, is idempotent, retries failed deletions, and emits an operational alert after repeated failure. Browser clients never receive this credential.
- A separate lightweight database recovery function runs through Supabase Cron every five minutes to expire stale processing leases; it does not call Gemini or perform long-running media work.
- Show the exact expiry time for any retained thumbnail/export and an `Expires soon` warning during the final 24 hours.
- Reopening a project keeps captions and styles visible but disables preview, retranscription, and MP4 export until the user selects the original local source.
- A restored or newly selected file must pass normal codec/duration checks and compare duration, dimensions, and the stored source fingerprint. Reject a different video by default; require an explicit replace-source workflow to attach it and revalidate timings.
- Project deletion removes the retained caption document and any remaining media. Media expiry alone does not delete captions.

### 10.7 Phase 5 acceptance criteria

- Signed-out users cannot access project/editor routes or private media.
- User A cannot list, read, modify, export, or delete User B's projects or objects, including through direct API calls.
- Refreshing the browser preserves the authenticated session and latest saved edit.
- When Chrome retains the IndexedDB file handle, reopening requests file permission and reconnects the matching local source; denied/missing handles fall back to the picker without losing captions.
- Two tabs editing an old and new document cannot silently overwrite each other.
- Account, RLS, and Storage-policy tests cover positive and negative cases.
- A retention test uses the actual Supabase Cron schedules and proves terminal transcription removes temporary audio, hourly cleanup removes a 23-hour-expired abandoned object by the 24-hour SLO under a healthy scheduler, stale leases are recovered within the five-minute interval, overdue objects trigger the admin email path, 72-hour derived media is removed, captions remain, and repeated cleanup is harmless.
- Capacity tests reject extracted audio at or above the configured sub-50-MB ceiling and a valid temporary object that would exceed the application storage budget before upload begins.
- The derived login, projects dashboard, account menu, project cards, empty/loading/error states, and New Project/delete dialogs pass dark/light visual review, token-only color checks, and keyboard-only operation.
- The theme control appears on login, dashboard, and editor; System follows OS changes live, explicit choices persist per browser, and blocked storage falls back without a flash or broken controls.
- The dashboard and dialogs use CaptionDeck logo/copy only, contain no credits/billing placeholders, and state accurately that the original video is local.

## 11. Phase 6 — production export and Vercel deployment

- Keep client-side Mediabunny export as the first production export path if four-minute stress tests remain reliable.
- Move export to a worker or managed rendering backend only if browser memory, device compatibility, or background-tab limitations fail acceptance.
- Add export progress, cancellation, failure recovery, and download retry.
- Verify video codec, audio codec, rotation metadata, dimensions, frame rate, and duration.
- Deploy preview and production environments separately.
- Do not treat Vercel Hobby as the production commercial hosting plan. Before launch, select a Vercel plan whose terms and verified function duration cover Cosmetics.lk's use, or deploy the same executor to an approved external worker platform.
- Configure environment variables only in the correct Vercel environment.
- Add security headers, error monitoring, request limits, transcription rate limits, and retention rules for temporary audio/derived media.
- Run a pre-release smoke test using a mixed Sinhala/English fixture on desktop and mobile browsers.

## 12. Testing strategy

### Unit tests

- Theme preference resolution covers System/light/dark, invalid values, blocked storage, and live OS changes only while System is selected.
- Static token enforcement rejects hardcoded hex colors in UI components; approved literal colors remain confined to the source token file and canvas caption-style definitions.
- Caption split, merge, grouping, wrapping, and SRT parsing/serialization.
- Cue-duration normalization: reject manual durations below 300 ms and merge auto-generated/regrouped cues that cannot meet the 600 ms target.
- Legacy/FM-to-Unicode and Unicode-to-FM conversion against the reviewed `CONS`, `IND`, `SIGN`, and approved `PRE` mappings; verify ordering, normalization, preservation, and structured warnings. `ඊ` and `ඕ` require verified FMAbhaya mappings before release; fixtures for `ඌ ඍ ඎ ඏ ඐ ඖ ඤ ඦ ඬ ඟ` verify warning plus explicit whole-word Unicode fallback/correction behavior.
- Mixed-script run splitting keeps English, digits, whitespace, and punctuation in Inter runs while preserving Unicode grapheme and word boundaries.
- Font coverage lookup reports every required-but-absent key, never drops input, and offers only a coverage-qualified explicit fallback.
- Legacy render-cache keys and invalidation cover text, font ID/hash, size/style, spacing, outline metrics, and wrap width; repeated playback frames do not reconvert or remeasure unchanged captions.
- Catalog alias normalization handles quoted, spaced/unspaced, case-varied, and approved `4u-` `clipboardFamilyNames` while rejecting unknown and fuzzy matches.
- FM font styling rejects synthetic bold and fixes both FM and companion Inter runs at verified weight `400`.
- Timeline snapping and collision rules.
- Undo/redo command history.
- Style inheritance and override reset.
- Word highlight selection at boundary timestamps.
- Transition progress calculations.
- Versioned sampled-source fingerprint generation for small and large fixtures.
- Transcription-job state transitions, quota reservation/release, active-job uniqueness, and alert deduplication.

### Integration tests

- Root-layout tests prove the pre-paint theme attributes hydrate without an uncontrolled mismatch, `suppressHydrationWarning` is scoped to `<html>`, and a configured CSP supplies a valid nonce rather than enabling `unsafe-inline`.
- Next.js metadata contains `CaptionDeck — Cosmetics.lk` plus the verified favicon/Apple/PWA assets, and logo assets render on login, dashboard, and editor without layout shift.
- Theme controls on login, dashboard, and editor stay synchronized, persist explicit choices, follow live OS changes in System mode, and fall back safely when browser storage is blocked.
- Non-modal inspector tests keep timeline clicks, cue keyboard selection, scrubbing, transport, and playback available while a panel is open. Modal New Project/delete/Remove All dialogs trap focus, make the background inert, close safely, and restore invoking focus.
- Remove All Captions requires confirmation and produces exactly one undo-history entry restoring the complete prior cue set.
- Local source selection to temporary-audio upload to transcription to editable document, including terminal-state audio deletion.
- Signed-out and over-quota transcription requests are rejected before Gemini is called.
- Quota/storage reservation occurs before a signed upload token is issued; simultaneous reservation attempts leave one active job and consistent counters.
- User A submitting User B's job ID or audio path cannot finalize, transcribe, read, or delete User B's object.
- The editor reloads during `processing`, resumes authenticated polling, and receives the persisted result without starting a second Gemini call.
- Forced provider timeout, Vercel termination simulation, stale lease, retry, and retry exhaustion all reach the specified state without double quota charging.
- Actual Supabase Cron jobs invoke five-minute lease recovery and hourly bounded cleanup; forced failure appears in job history, alerts, and succeeds on retry.
- Chrome file-handle reopen covers granted, prompt, denied, moved-file, changed-file, and picker-fallback paths.
- Autosave with optimistic concurrency.
- Login, logout, reset, and protected-route behavior.
- Project and Storage RLS ownership isolation.
- Preview renderer and export renderer using the same project document.
- Bundled `FontFace` loading is lazy, deduplicated by font ID/hash, handles cold success/failure and warm cache reuse, and blocks export until the selected face and prepared runs are ready.
- Clipboard HTML converts only recognized FM font runs after preview; plain ASCII presents editable per-word guesses and cannot commit without confirmation, including a `Pkao` `false-English guess` fixture.
- Legacy SRT import requires an explicit source type/font, preserves the original payload through confirmation, and stores only accepted Unicode captions.
- FMAbhaya missing-key fallback is warning-driven and confirmed; FMMalithi and all unverified catalog entries remain unavailable in production.
- Explicit legacy typing covers longest-match buffering, live Unicode preview, backspace, caret replacement, delimiter/explicit commit, mode switch, focus change, unknown sequences, literal-English escape, and one-step undo; persisted caption text is Unicode after every commit.

### Visual and media regression tests

- Capture `/login`, dashboard empty/populated states, New Project dialog, editor shell, Captions Editor/Generate/Import, Styles Templates/Styles/Fonts/Presets, Display, Transitions, Position, delete confirmation, and Remove All confirmation in both dark and light themes at the primary desktop viewport.
- Add golden UI frames with approved Sinhala strings in cue chips and caption-list rows in both themes. Include a Sinhala project title and template preview in the fixture, verify the bundled Noto Sans Sinhala face/weight actually loaded, and fail if rendering uses an installed-font fallback, shows missing-glyph boxes, clips marks, changes wrapping unexpectedly, or shifts after capture readiness.
- Add narrow-width snapshots proving the tab bar scrolls, the panel docks below, timeline/transport remain visible, cue chips remain selectable/non-overlapping, and content works at 200% browser zoom. Do not label these snapshots as full mobile acceptance.
- Verify the documented contrast baselines in both themes, including cue numbers and panel metadata. Focus rings must retain the 2 px offset and meet at least 3:1 against every adjacent surface; include regression checks for the copper-button edge case.
- Compare default, hover, selected/active, focus, disabled, loading, empty, validation, and error states for shared primitives and data screens. Semantic states must include icon/text, not color alone.
- Brand review rejects SinCap naming/logo/copy, violet/indigo chrome, red playhead, reference credits, AI Edit, plain white timeline scrollbar, or overlapping cue chips.
- Golden frames for Sinhala, English, mixed text, outlines, pills, highlighted words, positions, and each transition.
- FMAbhaya golden frames use the ten team-approved Unicode-column sentences in `fm_font_test.html` as source. Never use its generated FM-column strings as truth because some contain missing or misordered keys.
- For each candidate binary, visually compare the `ALL consonants`, `ALL vowels`, `ALL vowel signs`, `ALL conjuncts`, and `Hard cases` sets with a Unicode reference and the approved Word output. The converter round-trip test proves only self-consistency and cannot approve a glyph mapping.
- Inspect `ණි`, `රු`, `ඩි`, and every consonant-plus-mark combination for overlap. Approve a pre-joined form only when a recorded visual comparison shows the overlay form fails.
- Compare identical timestamps from preview and export for FMAbhaya plus Inter mixed runs, wrapping, highlighting, outlines, fallback warnings, and 9:16, 1:1, and 16:9 layouts.
- Include everyday-word golden fixtures containing `ඊ` and `ඕ`; verify native weight `400` in preview/export and confirm that no synthetic bold is requested or drawn.
- Export frame comparisons at selected timestamps.
- Audio preservation and A/V duration checks.
- Test 9:16, 1:1, and 16:9 videos, including rotated phone footage.
- Codec fixtures for H.264/AAC MP4, HEVC `.mov`, WebM, incompatible MP4 audio, silent video, and corrupted/truncated input.
- Five-run transcription scoring against the approved ground truth with CER, WER, and glossary-term accuracy.
- Five-run cue-boundary scoring against human-marked starts/ends, including the `±150 ms` threshold, early-end failures, and unmatched/split/merged cues.

### Performance tests

- Measure the inline pre-paint theme resolver separately: it must complete before first paint without a visible theme flash. Token/theme switching and inspector UI add no work to the video canvas playback loop; compare frame timing before and after UI integration.
- Four-minute 1080x1920 video.
- Maximum expected caption and word counts.
- Timeline drag responsiveness and waveform generation time.
- Peak browser memory during transcription preparation and MP4 export.
- Legacy-font benchmarks use the defined 200-code-point/100-grapheme/50-run/two-line worst-case fixture and report conversion, run splitting, width measurement, cold first-font load, warm cache hit, and cached-frame drawing separately at 30 and 60 fps. Enforce conversion-plus-measurement p95 at or below 5 ms; cached legacy overhead at or below 3.3 ms/1.7 ms; and total canvas work at or below 26.7 ms/13.3 ms respectively on supported devices.
- Deployed Vercel executor duration for five four-minute fixtures, including Storage download, Gemini latency, parsing, and persistence; enforce the 240-second p95 gate.

## 13. Phase 2 implementation sequence

The next coding work should be delivered in this order:

1. Scaffold Next.js, establish §6A tokens/shared primitives, install pre-paint theme handling and metadata/brand assets, then port existing player/canvas/export behavior without feature changes.
2. Build the derived branded login shell and editor shell states before wiring authentication or editing behavior; obtain the required login visual review.
3. Provision the development Supabase project, establish the migration workflow, and create the Phase 2 ownership/quota/job schema plus private processing bucket.
4. Run the deployed platform spike: prove Supabase Cron can invoke hourly cleanup and five-minute lease recovery, then prove the Vercel Fluid Compute executor meets the 240-second p95 gate. Stop before processor implementation if either gate fails and select the documented external/paid fallback.
5. Add the real Supabase login/session gate, dashboard-based account procedure, RLS, and server-side authorization tests.
6. Implement atomic job/quota reservation and issue signed upload tokens only for server-derived paths.
7. Implement the protected Vercel finalize/run executor, lease recovery, retry rules, polling status endpoint, and browser-secret removal.
8. Add local-source codec, duration, browser-decode, sampled fingerprint, persistent Chrome file handle, extracted-audio size, and export-compatibility preflight.
9. Introduce the versioned caption-cue document with approximate word timing as the explicit default.
10. Add reducer/command-based editing with undo and redo.
11. Build the non-overlapping timeline ruler, copper playhead, word-group cue selection, zoom, styled scrolling, transport, non-modal inspector shell, and modal dialog primitive.
12. Add cue move/resize, snapping, nudging, split, merge, duplicate, delete, and confirmed one-step-undo Remove All.
13. Add Unicode SRT import only; reserve all Legacy/FM conversion paths for Phase 3A.
14. Generate and render waveform peaks in a worker.
15. Run Phase 1 regression tests and all Phase 2 acceptance tests, including both-theme UI/accessibility regressions, tenant isolation, quota race, executor timeout/recovery, polling, actual Cron cleanup, and cue-boundary timing gates.

Phase 3 should begin only after preview/export timing parity and timeline undo/redo are verified.

## 14. Definition of done

A phase is complete only when:

- Its functionality is implemented in the production application, not only in a spike.
- Automated checks and the phase-specific acceptance criteria pass.
- Preview and exported media are compared where rendering is involved.
- Every screen uses the §6A tokens and approved CaptionDeck logo/metadata; component code contains no hardcoded hex values or copied SinCap branding/copy.
- Login, dashboard, editor shell, panels, and true dialogs pass dark/light visual regression, keyboard/focus-order, reduced-motion, required-state, and contrast checks. Focus rings keep their 2 px offset.
- Non-modal inspectors leave timeline, cue selection, scrubbing, and transport operable and uncovered; true dialogs alone trap focus/inert the background. Dense timelines never overlap cue chips.
- System/light/dark behavior has no first-paint flash, follows the OS live in System mode, survives or safely rejects storage access, handles Next.js hydration/CSP correctly, and never changes preview/export pixels.
- Caption text remains Unicode through editing, storage, history, wrapping, highlighting, copy, and SRT export; legacy key strings exist only in transient prepared draw runs.
- Every shipping font binary has a recorded hash, source/version, and licensing/attribution row. Legacy fonts additionally require an approved design-family entry, complete visual coverage matrix, golden-frame evidence, and preview/export parity. Noto Sans Sinhala includes its bundled SIL OFL 1.1 text and passing UI golden frames; the initial legacy release exposes only FMAbhaya, while FMMalithi remains QA-only until its remaining sets pass.
- Legacy conversion/layout caches and lazy font loading pass their performance/error-state gates, and unsupported mappings or font keys are always visible and actionable rather than silently lost or substituted.
- Security boundaries are tested with denied cases, not only successful cases.
- Documentation and environment-variable examples are updated without real secrets.
- No real API key, access token, service-role key, or private media URL is committed or shipped to the browser.

## 15. Previous Issues.md reconciliation checklist

- Supabase deferred despite Phase 2 dependencies: resolved by Sections 7.1, 7.2, and 13. A real development Supabase project, migrations, Auth, minimum ownership schema, quota/job records, RLS, and the processing bucket are required in Phase 2; the development-only auth adapter was removed.
- Missing quota, transcription-job, and saved-preset tables plus obsolete team wording: resolved by Sections 7.2, 8.1, and 10.4. The plan defines `user_usage_daily`, `transcription_jobs`, and `caption_presets`, their ownership/write boundaries and indexes, and presets are user-saved only.
- Unbounded direct audio upload and cross-user path attack: resolved by Sections 7.2, 7.7, 7.8, 10.4, 10.5, 12, and 13. The server atomically reserves quota/job state before issuing a signed token for a server-derived path; later processing loads the canonical path from the owned job and ignores client-supplied paths.
- Daily cleanup cannot guarantee 24-hour deletion: resolved by Sections 10.6 and 10.7. Abandoned media expires at 23 hours, cleanup runs hourly, the healthy-scheduler SLO is 24 hours, and overdue objects alert operators.
- Repeated source picking and undefined fingerprint: resolved by Sections 7.7, 10.7, 12, and 13. Chrome file handles are stored in IndexedDB with permission/fallback behavior, and fingerprint `v1` uses metadata plus first/middle/final sampled hashes rather than a full-file hash.
- Text-only quality gate misses early caption switching: resolved by Sections 5, 9, 12, and 13. The golden transcript now includes human cue boundaries, five runs score timing separately, at least 95% of boundaries must be within `±150 ms`, and early endings beyond 150 ms fail.
- Undefined administrator process and alert channel: resolved by Sections 7.2, 10.1, 10.5, and 10.7. The MVP uses a documented Supabase Dashboard account process with a named owner, and storage/cleanup alerts go to configured administrator emails with deduplication.

These previously reconciled safeguards remain in their authoritative plan sections.

## 16. Current Issues.md reconciliation checklist

- Phase-order conflict: resolved by §§7.6, 7.9, 8A.5, 8A.6, and 13. Phase 2 imports Unicode SRT only. Legacy typing, paste, and SRT conversion ship together in Phase 3A after the converter, mappings, alias catalog, and coverage matrix exist.
- Common `ඊ`/`ඕ` mappings unresolved: resolved as a production release gate in §§8.2, 8A.2, 8A.6, 8A.8, and 12. Both mappings require Word/Unicode-reference approval for the exact FMAbhaya binary; otherwise Phase 3A remains QA-only. Other unresolved characters require correction or an explicitly confirmed whole-word Unicode fallback before export.
- Clipboard names absent from catalog: resolved by §§8.1, 8A.3, 8A.5, and 12. Every entry has reviewed `clipboardFamilyNames`; CSS family lists use normalized exact alias matching with no fuzzy detection.
- No FM bold rule: resolved by §§8.2, 8A.9, and 12. Initial legacy fonts and companion Inter runs use verified weight `400`; weight controls and synthetic browser bold/italic are disabled until a real separately hashed style binary passes full QA.
- Direct FM typing unspecified: resolved by §§8A.1, 8A.2, 8A.5, 8A.8, and 12. A visible explicit legacy mode buffers keys, previews conversion, commits Unicode as one undoable edit, and prevents unknown sequences from entering silently.
- Undefined latency terms: resolved by §§8A.4 and 12. The worst-case fixture is 200 code points/100 graphemes/50 mixed runs/two lines, measured at both 30 and 60 fps with explicit millisecond p95 limits.
- Inconsistent `Pkao` terminology: resolved in §§8A.5 and 12. The plan consistently calls this a `false-English guess`.

Every unresolved item in the current `Issues.md` is covered. Items listed there as already fixed remain in their authoritative plan sections.
