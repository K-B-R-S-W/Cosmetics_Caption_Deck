# CaptionDeck Implementation Plan

## 1. Product goal

CaptionDeck is a private Cosmetics.lk web application for turning short videos (maximum four minutes) into captioned MP4 files.

The core workflow is:

1. Sign in.
2. Create a project and upload a video.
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
- The 15 reference screenshots supplied on 2026-10-03.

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

## 3. Feasibility conclusion

All visible caption styles and effects in the reference screenshots can be added to CaptionDeck.

The current canvas renderer already supports the basic mechanism: it draws video frames and caption graphics into the same canvas for preview and MP4 export. It can be extended with font templates, per-word coloring, backgrounds, shadows, scaling, fading, sliding, and position controls.

Two technical changes are required before advanced effects are reliable:

1. Captions must have stable IDs and millisecond timing instead of relying only on mutable array positions and decimal seconds.
2. Each rendered caption cue must contain word timing metadata. The tested transcription routes provide sentence timing, not reliable word timing, so proportional word timing derived from the sentence interval is the default. It must be marked `approximate` in the document and UI. Provider word timing may replace it only after that provider passes the transcription-quality gate; users may also correct word boundaries manually.

Preview and export must call the same rendering functions. A style or transition is not complete if it looks different in the downloaded MP4.

## 4. Revised delivery order

The original roadmap placed the Next.js migration after timeline and styles. The safer implementation is to introduce a minimal Next.js foundation and access gate during Phase 2, then build the timeline and style system as reusable React/TypeScript modules. Authentication must exist before a server route can spend Gemini quota; hiding the key on the server does not prevent anonymous abuse by itself. This also prevents a large plain-JavaScript timeline from being written once and rewritten immediately afterward.

The phases below preserve the completed Phase 0 and Phase 1 work while adjusting the remaining order.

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
- Create a manually verified mixed Sinhala/English ground-truth transcript and record the current model's accuracy across five independent runs.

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

## 7. Phase 2 — application foundation and timeline editor

Status: next implementation phase.

### 7.1 Next.js foundation

- Create a Next.js App Router application using TypeScript.
- Separate the editor into video player, canvas preview, timeline, caption inspector, style inspector, position inspector, and export modules.
- Keep the editor usable locally with a development-only authentication adapter until Supabase is connected.
- Put Gemini access behind a server route that requires a verified signed-in session. No Gemini secret may be present in client JavaScript or browser storage.
- Pin package versions and commit the lockfile.

### 7.2 Minimum authentication and quota gate

This access gate is part of Phase 2 and must be completed before enabling the Gemini server route:

- Add the branded `/login` page with administrator-created email/password accounts; public sign-up remains disabled.
- Establish cookie-based sessions and protect the editor plus every transcription endpoint on the server.
- Reject missing or invalid sessions before reading an upload or calling Gemini.
- Add per-user request limits, one active transcription per user, a configurable daily quota, and structured `401`, `403`, `429`, and provider-failure responses.
- Keep all provider and service-role secrets server-only.
- Add negative tests proving a signed-out request and a forged project ID cannot spend Gemini quota.

The complete projects dashboard, password-reset experience, persistence, and media storage remain in Phase 5, but basic authentication is no longer deferred until then.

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
- Segment times cannot exceed the video duration.
- Words remain inside their parent segment.
- Stable IDs survive reorder, split, merge, undo, and redo.
- Overlap is prevented by default, with an explicit future option if overlapping captions are ever needed.
- Approximate word intervals are distributed within their parent sentence/cue and must be recalculated after text or cue-boundary edits until a user manually adjusts them.

### 7.4 Timeline interface

Implement the reference workflow with:

- Time ruler and draggable playhead.
- Horizontal scrolling and zoom controls.
- Caption-cue blocks sized and positioned by duration; the blocks represent the actual word groups shown in the video, not hidden sentence segments.
- Dragging a block to move a cue.
- Dragging left or right handles to resize timing.
- Snapping to the playhead, neighboring captions, detected silence, and video bounds.
- Keyboard and button nudges, initially `-30 ms` and `+30 ms`.
- Add, edit, delete, duplicate, split-at-playhead, and merge-with-next.
- Multi-step undo and redo for every caption or style mutation.
- Selection synchronized among the timeline, caption list, preview, and playhead.
- Auto-scroll that follows playback but temporarily yields when the user manually scrolls.
- Spacebar play/pause and documented editing shortcuts.

### 7.5 Waveform

- Decode audio once and generate down-sampled waveform peaks in a Web Worker.
- Cache peaks per source-video fingerprint.
- Render peaks on canvas rather than creating thousands of DOM nodes.
- Draw silence regions or speech boundaries used by snapping.
- Keep timeline interaction responsive for a full four-minute video.

### 7.6 SRT import and legacy Sinhala decision

- Support Unicode SRT import in Phase 2.
- Include Legacy/FM Sinhala SRT conversion because the reference workflow and Cosmetics.lk's Sinhala archive make it relevant.
- Require the user to choose `Unicode SRT` or `Legacy/FM SRT`; never guess and silently transform the file.
- For legacy input, show a conversion preview and require confirmation before replacing project captions.
- Maintain explicit, versioned character-mapping fixtures supplied or approved by the team. Unmapped characters must be reported, not discarded.
- Keep the original imported file available for the current session so a failed conversion can be undone.

### 7.7 Upload compatibility gate

- Enforce the four-minute duration limit and a configurable file-size limit, initially 250 MB.
- Probe the actual video and audio codecs, dimensions, rotation, duration, and browser decodability rather than trusting the extension or MIME type.
- Accept the production baseline MP4/H.264/AAC when decoding and export preflight both pass.
- Reject unsupported HEVC `.mov` or incompatible audio before project creation, with a clear message and conversion instructions. Server-side conversion is a future enhancement, not an implicit MVP promise.
- Permit audio passthrough only when the codec is compatible with MP4 output. Otherwise require a supported transcode path or stop before editing/export rather than producing a silent or corrupt file.

### 7.8 Phase 2 acceptance criteria

- A user can correct all caption timings without typing numeric timestamps.
- Drag, resize, zoom, scroll, and playhead movement remain smooth on the four-minute maximum fixture.
- Undo and redo restore exact caption text and timing.
- No edit produces negative, zero-length, out-of-range, or accidental overlapping captions.
- Preview timing and exported MP4 timing match within one output video frame.
- Existing Phase 1 transcription, safe zone, SRT, and MP4 capabilities still pass regression tests.
- Signed-out users cannot open the editor or call the Gemini route, and authenticated users are rate/quota limited.
- Unicode and approved Legacy/FM SRT fixtures import without silent text loss.
- Unsupported HEVC or audio-codec fixtures are rejected before editing with an actionable explanation.

## 8. Phase 3 — styles, display effects, transitions, and positioning

### 8.1 Style architecture

Separate the four reference sub-tabs so their meanings are not conflated:

- `Templates`: complete curated combinations of typography, highlight behavior, background, position, word grouping, and transition.
- `Styles`: manual visual controls for fill, outline, shadow, box/pill, spacing, and per-cue overrides.
- `Fonts`: Sinhala-safe font family, weight, italic support, fallback, and preview selection.
- `Presets`: user/team-saved configurations created from the current settings. Built-in templates remain immutable; presets are named, duplicable, and deletable by their owner.

Store global settings plus optional per-cue overrides. Selecting a template copies its values into the editable project configuration rather than modifying the shared template.

Start with a small curated set inspired by the reference screenshots:

- Clean white with black outline.
- Green spoken-word highlight.
- Orange/red emphasis.
- Cyan boxed emphasis.
- Gold block.
- Cursive mixed-language style, only if the chosen fonts fully support Sinhala glyphs.

Every preset must define fallbacks for unsupported Sinhala weights or glyphs.

### 8.2 Text controls

- Font family with a Sinhala-safe allowlist.
- Font size, weight, italic where supported, letter spacing, line height, and alignment.
- Text fill, outline color and width, shadow color/blur/offset.
- Background box or pill with color, opacity, padding, and corner radius.
- Maximum line width and line wrapping.
- Global apply and per-caption override/reset.

Do not allow arbitrary remote font URLs. Fonts used by export must be bundled or loaded and verified before rendering begins.

### 8.3 Word display and highlighting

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
- Animation speed from `0.5x` to `2x`.
- Apply globally or override per caption.
- Reduced-motion preview option for accessibility; exported output still follows the selected effect.

Transitions should affect caption graphics only, never the source video frames.

### 8.5 Positioning

- Top, center, and bottom presets.
- Default new projects to the lower safe zone, not center, so captions are less likely to cover the speaker's face.
- X and Y sliders using normalized coordinates so settings work at different resolutions.
- Direct dragging in the video preview.
- Safe-zone boundaries and optional snap-to-safe-zone behavior.
- Clamp the complete caption box inside the output frame unless the user explicitly disables the clamp.

### 8.6 Phase 3 acceptance criteria

- Sinhala, English, and mixed lines render without broken shaping or split characters.
- Every style, highlight, position, and transition looks equivalent in preview and MP4 export.
- Changing word grouping does not alter transcript content or word timing.
- Global styles and per-caption overrides can be reset predictably.
- Safe-zone warnings work at 9:16, 1:1, and 16:9 output ratios.
- Approximate timing is visibly identified, and active-word color plus box highlighting match between preview and export.

## 9. Phase 4 — transcription hardening and secure processing

- Replace client-side Gemini requests with an authenticated server endpoint.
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

- Compare five independent runs against a human-approved mixed Sinhala/English ground-truth transcript.
- Normalize whitespace and Unicode consistently, then report character error rate (CER), word error rate (WER), and exact spelling accuracy for glossary/brand terms.
- Initial acceptance threshold: median normalized CER no greater than 15%, worst-run CER no greater than 25%, and 100% exact match for the fixture's required glossary terms.
- Store all five scores and model/settings metadata. A single unusually good run is not release evidence.
- If the threshold is not met, keep transcription labeled as draft and require manual review; do not weaken the score silently.

The exact Gemini upload mechanism must be selected after a production spike measures Vercel request limits, execution time, and the size of extracted four-minute audio. Large media should use direct private storage upload rather than passing through a normal server-action body.

## 10. Phase 5 — complete account experience, projects, and storage

### 10.1 Login experience

Extend the minimum Phase 2 access gate into a complete account experience with:

- Email and password sign-in.
- Password reset.
- Clear loading, validation, invalid-credential, and network-error states.
- Optional email magic link only if the team wants passwordless access.
- Redirect to the projects dashboard after a verified session is established.
- Sign-out from the application header.

Public sign-up should be disabled for an internal Cosmetics.lk tool unless self-registration is explicitly required. Accounts can initially be invited or created by an administrator.

### 10.2 Session implementation

- Use Supabase Auth with the current SSR package recommended by Supabase for Next.js cookie-based sessions.
- Protect project and editor routes on the server as well as in the client UI.
- Use the public/publishable Supabase key in the browser; keep service-role and other secret keys server-only.
- Do not use user-editable metadata for authorization.
- Do not cache authenticated responses that can set or refresh session cookies.

### 10.3 Projects dashboard

Match the useful behavior shown in the reference:

- New Project card.
- Upload dialog with video preview, detected resolution, duration, file validation, and editable project name.
- Project cards with thumbnail, title, modified time, duration, and status.
- Open, rename, duplicate, and delete actions.
- Confirmation before deletion and clear behavior for deleting associated storage objects.
- Autosave indicator inside the editor.
- Media state on every card: `Available`, `Expires soon`, or `Source expired — re-upload to continue preview/export`.

Credits and billing are out of scope for the internal MVP.

### 10.4 Data model

Use a small ownership-based model:

- `profiles`: one row per authenticated user for display information only.
- `projects`: owner ID, title, source metadata, private storage path, caption/style document as `jsonb`, document version, timestamps, and processing status.
- `project_exports`: project ID, owner ID, output path, format, status, failure message, and timestamps, only if exported files are retained.

For videos under four minutes, storing the editable caption document as versioned `jsonb` keeps autosave atomic and avoids hundreds of small row updates. Add optimistic concurrency using the document version so an old browser tab cannot silently overwrite newer edits.

Database requirements:

- Enable Row Level Security on every exposed table.
- Grant only the operations each role requires.
- Give authenticated users access only to rows where the indexed `user_id` matches `(select auth.uid())`.
- Give update policies both `USING` and `WITH CHECK` ownership predicates.
- Index every foreign key and every ownership/filter column used by policies.
- Use migrations committed to the repository and test both permitted and forbidden access.

### 10.5 Storage

- Use a private source-video bucket, organized by `user_id/project_id/...`.
- Use a separate private exports bucket if rendered files are retained.
- Enforce ownership with Storage RLS for select, insert, update, and delete as required.
- Remember that overwrite/upsert requires select and update permissions in addition to insert.
- Use the Storage API to create and delete objects; do not mutate storage metadata tables directly.
- Prefer signed, short-lived access when a server process needs a private object.

Storage-capacity controls:

- Keep the upload limit configurable and initially cap each source file at 250 MB in addition to the four-minute limit.
- Record object size in the project row and track active source/export bytes before issuing an upload.
- Configure an application storage budget below the provider quota, warn administrators at 80%, and block new uploads before the reserved budget is exhausted. Do not assume the provider dashboard will prevent a failed user workflow gracefully.
- Upload directly to private Storage rather than proxying large video bodies through a normal Vercel request.
- Treat provider free-tier capacity and idle-pausing behavior as development constraints, not a production availability guarantee; reassess the plan before production launch.

### 10.6 Three-day media retention

- Source videos, generated thumbnails, extracted audio, and retained exported videos expire 72 hours after their respective upload/export completion times.
- Caption text, word/cue timing, styles, project metadata, transcription provenance, and audit data remain until the user deletes the project.
- A server-owned cleanup job runs at least once daily. It finds expired objects, deletes them through the Storage API, records completion/failure, clears object paths, and changes the project media state to `expired`.
- The cleanup job uses a server-only privileged credential, is idempotent, retries failed deletions, and emits an operational alert after repeated failure. Browser clients never receive this credential.
- Show the exact expiry time after upload and an `Expires soon` warning during the final 24 hours.
- After expiry, keep the project and captions visible but disable preview, retranscription, and MP4 export until the user re-uploads the source.
- Re-upload must pass the normal codec/size checks. Compare duration, dimensions, and a stored source fingerprint; warn before attaching a materially different video to existing timings.
- Project deletion removes the retained caption document and any remaining media. Media expiry alone does not delete captions.

### 10.7 Phase 5 acceptance criteria

- Signed-out users cannot access project/editor routes or private media.
- User A cannot list, read, modify, export, or delete User B's projects or objects, including through direct API calls.
- Refreshing the browser preserves the authenticated session and latest saved edit.
- Two tabs editing an old and new document cannot silently overwrite each other.
- Account, RLS, and Storage-policy tests cover positive and negative cases.
- A retention test advances media beyond 72 hours, runs cleanup twice, and proves media is gone, captions remain, re-upload is requested, and repeated cleanup is harmless.
- Capacity tests reject an oversized file and a valid file that would exceed the configured storage budget before upload begins.

## 11. Phase 6 — production export and Vercel deployment

- Keep client-side Mediabunny export as the first production export path if four-minute stress tests remain reliable.
- Move export to a worker or managed rendering backend only if browser memory, device compatibility, or background-tab limitations fail acceptance.
- Add export progress, cancellation, failure recovery, and download retry.
- Verify video codec, audio codec, rotation metadata, dimensions, frame rate, and duration.
- Deploy preview and production environments separately.
- Configure environment variables only in the correct Vercel environment.
- Add security headers, error monitoring, request limits, rate limits for transcription, and retention rules for source/export media.
- Run a pre-release smoke test using a mixed Sinhala/English fixture on desktop and mobile browsers.

## 12. Testing strategy

### Unit tests

- Caption split, merge, grouping, wrapping, and SRT parsing/serialization.
- Legacy/FM-to-Unicode conversion with approved mapping and unmapped-character reporting.
- Timeline snapping and collision rules.
- Undo/redo command history.
- Style inheritance and override reset.
- Word highlight selection at boundary timestamps.
- Transition progress calculations.

### Integration tests

- Upload to transcription to editable document.
- Signed-out and over-quota transcription requests are rejected before Gemini is called.
- Autosave with optimistic concurrency.
- Login, logout, reset, and protected-route behavior.
- Project and Storage RLS ownership isolation.
- Preview renderer and export renderer using the same project document.

### Visual and media regression tests

- Golden frames for Sinhala, English, mixed text, outlines, pills, highlighted words, positions, and each transition.
- Export frame comparisons at selected timestamps.
- Audio preservation and A/V duration checks.
- Test 9:16, 1:1, and 16:9 videos, including rotated phone footage.
- Codec fixtures for H.264/AAC MP4, HEVC `.mov`, WebM, incompatible MP4 audio, silent video, and corrupted/truncated input.
- Five-run transcription scoring against the approved ground truth with CER, WER, and glossary-term accuracy.

### Performance tests

- Four-minute 1080x1920 video.
- Maximum expected caption and word counts.
- Timeline drag responsiveness and waveform generation time.
- Peak browser memory during transcription preparation and MP4 export.

## 13. Phase 2 implementation sequence

The next coding work should be delivered in this order:

1. Scaffold Next.js and port the existing player/canvas/export behavior without feature changes.
2. Add the minimum login/session gate and server-side authorization tests.
3. Move transcription behind the protected, rate-limited server route and remove every browser secret.
4. Add upload codec, duration, size, and export-compatibility preflight.
5. Introduce the versioned caption-cue document with approximate word timing as the explicit default.
6. Add reducer/command-based editing with undo and redo.
7. Build the timeline ruler, playhead, word-group cue selection, zoom, and scrolling.
8. Add cue move/resize, snapping, nudging, split, merge, duplicate, and delete.
9. Add Unicode and preview-confirmed Legacy/FM SRT import.
10. Generate and render waveform peaks in a worker.
11. Run Phase 1 regression tests and all Phase 2 acceptance tests.

Phase 3 should begin only after preview/export timing parity and timeline undo/redo are verified.

## 14. Definition of done

A phase is complete only when:

- Its functionality is implemented in the production application, not only in a spike.
- Automated checks and the phase-specific acceptance criteria pass.
- Preview and exported media are compared where rendering is involved.
- Security boundaries are tested with denied cases, not only successful cases.
- Documentation and environment-variable examples are updated without real secrets.
- No real API key, access token, service-role key, or private media URL is committed or shipped to the browser.

## 15. Issues.md reconciliation checklist

- Authentication order: covered by Sections 4, 7.1, 7.2, 7.8, and 13. Login/session enforcement now precedes the Gemini server route.
- Missing reliable word timing: covered by Sections 3, 7.3, 8.3, and 9. Proportional approximate timing is the default and must be labeled.
- Separate Templates, Styles, Fonts, and Presets tabs: covered by Section 8.1 with distinct ownership and behavior.
- Active-word box highlight: covered by Section 8.3 with fill, text, opacity, padding, and radius controls.
- Legacy/FM SRT import decision: included in Sections 7.6 and 12 with explicit selection, preview, versioned mappings, and failure reporting.
- Unsafe center default: covered by Section 8.5; new projects default to the lower safe zone.
- Timeline grouping ambiguity: resolved in Sections 7.3 and 7.4; timeline blocks are the rendered word-group cues users edit.
- Three-day retention ambiguity: covered by Sections 10.3 and 10.6; ephemeral media is deleted after 72 hours while the caption document remains and requires source re-upload.
- Free-tier storage pressure and large uploads: covered by Sections 7.7, 10.5, and 10.7 with size, capacity, direct-upload, and retention controls.
- HEVC/MOV and incompatible audio: covered by Sections 5, 7.7, and 12 with real decode/export preflight and clear rejection.
- Unstable alternative readings: covered by Section 9; the experiment uses surrounding context, never auto-replaces, and ships only if measured improvement is demonstrated.
- Variable transcription and missing ground truth: covered by Sections 5, 9, and 12 with a human-approved transcript, five-run CER/WER measurement, glossary accuracy, and explicit thresholds.

All unique `Issues.md` items are planned. The duplicated three-day-retention issue is intentionally represented once.
