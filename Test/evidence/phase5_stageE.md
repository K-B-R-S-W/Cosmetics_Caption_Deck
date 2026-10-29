# Phase 5 Stage 5E - Part 1: source reconnect audit and plan

2026-10-28, Asia/Colombo. Audited HEAD: `7daea68`. Initial `git status --short`: empty (clean). AGENTS.md and CLAUDE.md were read first. This is a source audit and proposal, not implementation or live verification. Only this evidence file is created; the separate top-bar change is excluded. Owner-supplied state: 5A-5D are closed; this agent did not independently verify deployed migrations or production behavior.

Authority: `Test/evidence/phase5_stageA.md:139-145,187-195` reserves saved-identity comparison, gesture/picker fallback, replace confirmation and timing review for 5E. `Test/evidence/phase5_stageD.md:71,84-86,145,271-274` supplies the source/projection and job-precedence decisions. Earlier audit observations are rechecked below rather than treated as current code. All numbered source references below were checked against this HEAD. Proposed behavior is explicitly distinguished from verified behavior.

Citation abbreviations: **EC** = `components/editor/EditorClient.tsx`; **M5A** = `supabase/migrations/20261027052751_phase5_stage_a_foundations.sql`; **M5C** = `supabase/migrations/20261027113758_phase5_stage_c_project_mutations.sql`; **MS** = `supabase/migrations/20261028002144_phase5_stage_d_project_save.sql`; **MD** = `supabase/migrations/20261028100000_phase5_stage_d_project_duplicate.sql`. These resolve to repository files, not deployed catalog evidence.

## 1. Verified current behavior

### 1.1 Saved data and local identity

- The brief's phrase "summary in the document" needs a correction: the bounded summary is the separate `projects.source_metadata` JSONB column, alongside `caption_document`, not a field inside caption document format 17. The document root whitelist has no media identity. `lib/projects/projectDocument.ts:257-270,342-348,354-380`; `supabase/migrations/20261003000000_phase2_schema.sql:80`; `MS:104-108`.
- The summary permits only optional `fileName`, duration, width, height and container, or `{}`. Filename: 1-255 code points, no controls, separators or colon; duration finite positive <=86400 seconds; dimensions positive integers <=100000; container mp4/quicktime/webm; JSON <=4096 bytes. These descriptive bounds do not expand the editor's four-minute support or its stricter codec admission. `lib/projects/projectDocument.ts:313-340`; `lib/editor/editorShellState.ts:1-7`; `lib/media/sourceProbe.ts:53-112`.
- `projects.source_fingerprint` exists, nullable, with a v1 JSON shape/check including sample hash, size, lastModified, duration, display dimensions, rotation and codecs. Normal create and Duplicate explicitly initialize NULL. Current owned-load columns omit it, and current save accepts/updates only document, schema, title and summary; it preserves whatever fingerprint is already in the row. This application's current save flow cannot establish or retrieve a persisted fingerprint. No conclusion about actual production values is made. `M5A:107-108,121-144`; `M5C:67-69`; `MD:79-82`; `lib/projects/projectPersistenceServer.ts:14-15,35-62,69-80`; `MS:26-28,98-108`.
- EC initializes source summary from the loaded row, but local File/probe/fingerprint are initially null. Accepted explicit selection computes a fingerprint, attaches the File and writes a bounded summary; it does not rename an owned project. Automatic recovery skips the summary update. The no-project editor still derives its local title from the filename. `EC:140-150,407-482`; existing regression evidence is `components/editor/EditorClient.persistence.test.tsx:246-275` (read, not executed).
- Paths, handles, object URLs and source bytes are absent from the save whitelist/DTO. Handles go to IndexedDB; File and object URL stay in editor state/refs; URL is revoked on replacement, source removal and unmount. This is a verified code-path boundary, not a network/privacy penetration test. `lib/projects/projectDocument.ts:257-270,313-380`; `lib/projects/projectPersistenceClient.ts:86-109`; `lib/media/sourceHandleStore.ts:1-3,59-96`; `EC:400-405,464-480,511-537`. Existing transcription intentionally extracts/uploads audio, not source video: `lib/transcription/client.ts:460-509,693-705,726-728,784-805`; 5E must not change that separate authorized flow.

### 1.2 Probe and fingerprint reliability

`lib/media/sourceProbe.ts:115-177` opens the File with Mediabunny BlobSource, discovers container/tracks, computes duration and queries codecs, display dimensions, rotation and browser decodability, then disposes the input. `:53-112` admits MP4/QuickTime, AVC, a supported MP4 audio codec, both decodable tracks and duration >0 and <=240 seconds. It does not impose a File byte-size limit, a timeout or cancellation, nor explicitly validate finite dimensions/rotation itself. The 150,000,000-byte limit is a transcription preflight, not an existing general reconnect limit (`lib/transcription/audioLimits.ts:3-21`).

Container/codecs are probed, not inferred from extension or File.type. Duration and dimensions describe decoded media, not semantic identity; they can change with remuxing/re-encoding or browser/library interpretation. Width/height are display dimensions and rotation is separately returned; comparison must not blindly rotate them a second time. Decodability is device/browser capability and should not be an identity field. These reliability implications are inferences from the probe contract, not measured cross-browser guarantees.

`lib/media/sourceFingerprint.ts:3,13-47,50-64,73-107` hashes labeled byte ranges with SHA-256: whole available bytes once for <=1 MiB, otherwise first/middle/last 1 MiB (ranges can overlap). It reads bounded samples, concatenates them in memory and returns a 64-hex sample digest plus technical fields. Filename is absent; lastModified is returned but not hashed. It is NOT a full-file content digest for larger files. Equal sampled bytes can miss edits elsewhere; a maliciously crafted file is not excluded. Re-encoding normally changes bytes; renaming alone need not. Browser timestamps are weak hints, never proof. Existing tests cover ranges, labels, deterministic output and metadata (`lib/media/sourceFingerprint.test.ts:30-86`); probe tests cover admission and conversion guidance (`lib/media/sourceProbe.test.ts:28-85`).

### 1.3 Recovery, authorization and lifecycle

The normal server route authenticates first, owner-loads by ID + verified user, denies missing/foreign/malformed IDs generically, and mounts EC only for editable supported data. It keys EC by account and project. Authorization already precedes recovery on this route; do not report a demonstrated foreign-project handle leak. `app/editor/page.tsx:18-48`; `lib/projects/projectPersistenceServer.ts:35-62`.

The handle store is project-only: `source-handles` IndexedDB keys are `projectId`, with no account namespace (`lib/media/sourceHandleStore.ts:1-3,19-22,59-80`). Recovery queries permission, requests it for prompt, reads getFile on granted and clears stale handles on exception (`:107-127`). EC calls it once per project from an effect, not a click (`EC:493-509`). The picker supports MP4/MOV, returning unsupported/cancelled/selected; ordinary file-input fallback already exists (`lib/media/sourceHandleStore.ts:130-163`; `components/editor/VideoStage.tsx:227-255`). Real permission behavior has not been exercised here.

For a loaded owned project, automatic recovery already preserves title/summary and therefore does not dirty that snapshot simply by attaching media (`EC:467-473`; `lib/projects/projectSaveCoordinator.ts:60-67`). Recovery nevertheless accepts any successfully probed file without comparison. Its effect cancellation fences the recover promise before calling handleFileSelect, while the later probe/hash work uses only a selection counter; sign-out does not invalidate that counter (`EC:412-456,493-509,511-512`; `components/editor/useProjectPersistence.ts:97-112`). Account/project remounts dispose the save coordinator, not a complete reconnect lifecycle (`app/editor/page.tsx:43`; `components/editor/useProjectPersistence.ts:38-40,84-90`). This is a lifecycle gap/race risk, not proof of a post-sign-out network write.

### 1.4 Action inventory

| Action | Verified current behavior / evidence | 5E recommendation without accepted media |
| --- | --- | --- |
| Caption text, styles, highlight, transitions, grouping, selection, undo/redo, title and autosave | Saved document hydrates independently of File; style/template application dispatches document configuration. EC:140-150,213-219,910-923; `components/editor/StyleInspector.tsx:435-445`; `lib/projects/projectDocument.ts:293-296` | Keep available, including intentionally empty documents. Caption list remains visible. Separate logical caption timeline from media playback duration. |
| Preview frames and canvas positioning | Canvas paints from video dimensions; otherwise black. Ready overlay hides unavailable media. `components/editor/VideoStage.tsx:65-113,189-245` | Disable video frames and direct canvas drag with a reason; retain numeric position controls, style samples and caption text. Do not present a blank video canvas as lost captions. |
| Play, scrub and previous/next media seek | Transport uses duration >0; timeline duration is currently local-media duration. Keyboard Space invokes play without its own source gate. `components/editor/Transport.tsx:35-45,57-62,85-122`; EC:539-555,683-690,1063-1069 | Disable all media paths including keyboard and programmatic handlers; logical cue selection/navigation stays available without seeking. |
| Timing edits, split/merge/range tools, word strip and timeline | Reducer uses local duration if set, else max cue end; RangeTimingPanel explicitly falls back to max cue end, but timeline Add/scrub require positive media-derived duration. `lib/captions/commands.ts:410-420,1501-1506`; EC:1170-1178; `components/editor/Timeline.tsx:628,701-722,852` | Keep document-only timing tools against logical bounds; disable listening/waveform-dependent snapping or audition. Empty document needs a defined positive add-cue extent, not a fabricated source duration. |
| SRT import | Disabled without ready local video. EC:1284-1292 | Permit document-only import after explicit bounded caption-timeline validation; this is an intentional guard change requiring tests, not existing capability. |
| Export MP4 | File + ready media + fonts gate; export reads File. EC:700-715,927-932 | Disabled: "Reconnect a local video to export." No cloud export or retained output. |
| Transcribe new audio | File/ready UI gate and File/fingerprint/project handler gate. EC:849-875,1230-1245 | Disabled until the selected media is accepted and timing review resolved. No source bytes uploaded by reconnect. |
| Existing job resume, cancel, retry and results | Resume is project-based without File; retry submits job ID, reusing existing audio. EC:811-895,1247-1258,1312-1319; `lib/transcription/client.ts:812-829` | Status/cancel may remain available without media. Retry is an old-audio job action, never transcription of the replacement. Gate retry/result use after replacement as described in section 3.5. |
| Voice Sweep | Built-in sweep highlight templates, not a new audio detector. `lib/captions/templates.ts:810-844,956-965`; `components/editor/StyleInspector.tsx:435-445` | Applying/editing the template stays enabled; live video animation preview requires media. Existing word timings remain editable; do not invent a source requirement or re-estimate timings automatically. |
| Waveform/silence guidance | File + local fingerprint load cached peaks; cleared on selection/removal. EC:374-398,425-427,525-527; `lib/media/waveformCache.ts:20-32,70-99` | Disabled/cleared until accepted source; invalidate old waveform with selection generation. Cache is also local and currently keyed by fingerprint, not account. |

Job precedence already protects saved content: only an untouched never-saved sentinel may auto-apply; otherwise completed jobs become an explicit available-result notice. Manual timing adds another replacement confirmation (`EC:783-847,937-940`; `Test/evidence/phase5_stageD.md:271`). Preserve this and strengthen it for source replacement; do not reset captions/history when reconnecting.

## 2. Findings with severity

1. **HIGH - saved identity is unavailable to reconnect.** Column/check exist, but neither load nor save transports it; same-name/different-content selection is accepted. Descriptive metadata alone cannot prove a saved-source match (section 1.1, EC:431-480). This blocks truthful cross-device "matched source" claims.
2. **HIGH - replacement can associate the wrong media with captions/jobs.** Selection resets media immediately, accepts without confirmation and clears retry UI, but does not bind existing job callbacks to the selected source (EC:407-429,783-895). A late job result can still arrive under the project job policy. No observed data-loss incident is asserted.
3. **HIGH - shorter-source timing is not reviewed.** Loaded metadata sets reducer videoDurationMs directly; commands then validate the whole document against it, while setVideoDuration does not itself validate or trim cues (EC:974-987; `lib/captions/commands.ts:410-420,1501-1506`). Inference: out-of-bounds existing cues can make subsequent commands fail. Preserve captions and add explicit review, never silent trimming.
4. **MEDIUM - automatic prompt and account-blind local handles.** Store and effect lack account scope/gesture distinction (section 1.3). Server authorization is already correct on the normal route; the missing defenses concern shared-browser retention, stale work and revocation during an open session.
5. **MEDIUM - unavailable media UX is incomplete.** Generic Choose Video overlay, media-duration timeline, disabled SRT and black preview do not explain retained saved content; keyboard playback lacks the UI gate (section 1.4). Caption editing itself already exists without File.
6. **MEDIUM - probe resource/capability failures are coarse.** Generic unreadable covers deleted/locked/etc; no timeout/cancel or general file-size preflight is present. Rotation/codec interpretation varies by device (section 1.2). Fingerprint samples are bounded; probing/waveform decoding can still be expensive.
7. **LOW - earlier report wording is stale.** The filename auto-rename observation in 5D Part 1 does not describe the current owned-project path; its implementation tests explicitly protect no recovery rewrite. The summary is not part of caption_document (section 1.1). No old evidence file is edited.

## 3. Proposed design (requires owner approval)

### 3.1 State contract

Keep reconnect state independent from caption/save/job state. Source attachment changes never dispatch document replacement, reset history, or modify title. All async outcomes carry account + project + selection generation; reject stale outcomes before local handle writes, attachment, metadata changes or callbacks. Pending candidate File/URL is separate from accepted File/URL; cancel/failure retains any existing accepted source. Revoke candidate URLs on cancel/replacement/unmount.

| Reconnect state | Presentation and actions | Persistence/media contract |
| --- | --- | --- |
| unauthorized / session ended | Generic session notice; no stored filename/handle access | No recovery, probe, handle read or write; stop local async outcomes. |
| source unavailable | "Your captions are saved. Reconnect a local video to preview, play or export." Offer Reconnect video | Only say saved when acknowledged baseline is saved; otherwise "Your captions are retained in this editor." Captions/settings remain editable; media disabled. |
| checking stored access | Quiet progress, Cancel | Authorized account-scoped lookup; query permission only, no prompt, no save. |
| permission needed | "Allow access to your local video"; Retry access / Choose video | requestPermission is invoked immediately in a click handler, before unrelated awaits; denied/revoked falls back to picker. |
| checking candidate | Inspecting video, Cancel | Probe + sample hash with generation/time/resource fences. No title, summary, accepted media or save mutation yet. |
| exact sampled match | "Matches the saved source checks" | May attach after passive granted recovery; no automatic metadata/fingerprint rewrite or save. Never claim full-byte identity. |
| probable / unknown / mismatch | Saved vs picked details and precise reason; Cancel / Use this file anyway / Pick another | Explicit confirmation required, including legacy/unknown identity. Cancel retains prior source/draft; Pick another replaces candidate only. |
| timing review | List count/extent beyond new duration; show both durations | Keep all cues; media remains disabled until explicit review choice. No automatic trim, shift or delete. |
| attached | Local-only source details, Replace video / Disconnect | Accepted media enables gated actions. Explicit identity/summary changes use the revisioned save path; pending/conflicted save is labeled accurately. |
| unreadable / unsupported / permission denied | Safe reason and conversion guidance where appropriate; Retry / Choose video | Keep captions, saved identity and previous accepted source; do not persist failure details or clear stored identity on a transient error. |

Use existing tokens, ModalDialog and cd-dialog-actions; focus returns to opener after Cancel/Escape; confirm choices and errors are keyboard reachable. Announce state transitions politely, not probing ticks. Stacked mobile notices must not obscure caption editing or save status. Existing scoped conventions: `app/styles.css:2217-2224,2233`; `EC:937-965`.

### 3.2 Comparison rules

Identity comparison is local only, from the authorized project's saved identity. Proposed duration tolerance: max(0.05s, min(0.25s, savedDuration * 0.001)); dimensions, normalized rotation and codecs exact. This tolerance is a proposed reconnect rule, not a reuse/change of transcription's quota tolerance. Never compare lastModified or filename as mandatory identity fields. Use the probe's display dimensions as returned; test rotated fixtures before finalizing normalization.

| Classification | Rule, in precedence order | User meaning / treatment |
| --- | --- | --- |
| unusable candidate (not an identity result) | Probe rejects codec/duration/decodability or file cannot be read | Explain local incompatibility, keep old source. A matching hash cannot override admission. |
| mismatch | Valid saved v1 and different size/sample hash, or incompatible duration/display geometry/rotation/codecs | "This video differs from the saved source." A re-encode can fall here even if visually similar. Offer explicit replacement; no silent acceptance. |
| exact (sampled) | Same supported v1, size and sampleSha256; technical fields meet rules | "Matches the saved source checks." Rename/timestamp-only change allowed. This is sampled equivalence, not an adversarial/full-file guarantee. |
| probable | No valid saved fingerprint, but saved duration + width + height all present and matching; any saved container also agrees | "Video details look similar; its identity cannot be verified." Filename may be shown as a hint only; require confirmation. |
| unknown | Missing/unsupported saved fingerprint and insufficient descriptive evidence; empty/new/legacy project | "No saved source identity is available." Confirmation establishes a new association, never retrospectively proves it was the original. |

Never downgrade a definite sample mismatch to probable merely because filenames or dimensions match. Re-encodes/remuxes get replacement confirmation; do not use perceptual/AI matching, upload samples or read the full file for hashing. Equal sampled bytes still miss changes elsewhere. NULL fingerprints and projects created before 5E remain usable and retain captions; no eager backfill or hydration save. An unsupported saved identity version is unknown with a notice, not coerced into v1.

### 3.3 Account-scoped recovery and gesture flow

Keep the existing server-owned load before mounting recovery. Add a client eligibility contract requiring loaded editable project + verified account ID; local no-project editor must never search project handles. New IndexedDB keys include an explicit key version, account ID and project ID. Never automatically adopt old project-only keys: those entries have no recorded account attribution. Ignore them; permit a fresh picker selection and remove the old key only as a deliberate local migration/forget action. Duplicate gets a fresh key with no handle and starts unavailable, even when its summary matches its parent.

Passive recovery queries permission only; granted -> getFile -> probe/compare -> attach only an exact sampled match. Prompt -> permission-needed UI. User Retry access calls permission request directly from its event; if access is still denied/unavailable, offer the existing picker fallback. Browsers without showOpenFilePicker use the normal file input/drag-drop with the same comparison/confirmation path; no automatic handle recovery promise is made. Permission errors are not ownership evidence.

On confirmed sign-out start, fence reconnect generations, cancel/ignore probes, revoke temporary URLs and release File references. Preserve existing cancelled/failed sign-out semantics: Stay does not discard media; failed sign-out can restart access checking after session validity is confirmed. Account switch/remount fences the former account's work. Recommend deleting the signing-out account's persisted handle/local-identity entries on successful sign-out, keeping other accounts isolated. Cross-tab sign-out notification must fence recovery as well; a local namespace is not encryption or protection against another person using an already unlocked browser profile. Do not promise immediate server revocation detection while offline. A rejected reauthorization must stop recovery before touching handles.

Automatic exact recovery does not rename, update summary/fingerprint, dirty a project or announce that identity was cryptographically proven. An invalid filename must not cause a newly confirmed fingerprint to be saved alongside an old, misleading summary: show a safe representable display summary or require a metadata-safe choice, while retaining the old project until confirmed.

### 3.4 Replace and timing

Show saved/picked filename, duration, display dimensions, container, rotation/codec differences where available; unknown fields say Unknown. No local paths, raw handles or raw hashes in the dialog. Use the three required choices: Cancel, Use this file anyway, Pick another. Confirmation is about the chosen local file and proposed saved identity; it never replaces captions or alters the project title.

Compute all cue/word extents before acceptance. For a shorter video with cues beyond its end, offer Cancel/Pick another, or explicitly Keep all captions and review timing. The latter attaches with an unresolved-timing warning, permits document-only edits and saves, disables MP4 export and out-of-range media seeking, and lists affected cues with jump-to-text actions. The user manually retimes/removes cues using existing undoable tools or reconnects the intended video. No bulk Fit/trim command is included. Longer video simply extends available media duration; captions are unchanged. Logical edit duration is max(existing cue end, accepted media duration), distinct from real seek bounds; for an empty source-less document use an explicit new-cue duration, not an invented media length. Word timings and manual timing provenance remain intact.

Only explicit confirmed binding/replacement updates descriptive summary and, if approved, persisted fingerprint. A simple Disconnect forgets the local attachment/handle, not the saved identity; a separate explicit forget-identity decision is unnecessary for initial 5E. The confirmed binding joins the exact document/title snapshot and expected revision in one save. Near 2 MiB / SQL JSONB cap, invalid metadata, offline, 401, lost ACK and revision conflict retain the local draft and candidate association with accurate unsaved status. On conflict do not rebase or retry against a newer revision automatically. Copy draft / Stay / Reload latest remain the existing policy; Reload discards local edits only after existing confirmation and reauthorizes/recompares media. No source bytes are added to copy-draft JSON.

### 3.5 Job precedence and replacement fencing

Attaching a sampled exact match is not permission to replay a completed job. Preserve 5D's untouched-sentinel-only automatic result rule. Once the user explicitly binds unknown/different media or replaces a source, fence all prior job-result auto-application for that editor generation, including a result already in flight; show old jobs as "from previously submitted audio; source not verified". No local fingerprint can retrospectively prove that legacy job audio came from this video.

Pending old jobs may continue server-side; do not delete/cancel jobs, storage rows, reservations or accounting as a reconnect side effect. Status and explicit cancel remain usable. Disable a bare old-job Try again after source replacement; a deliberate retry must state it uses the already submitted audio, not the new video. Completed old results may be explicitly applied only through the existing replacement confirmation plus the old-audio warning and timing validation. New transcription uses the accepted File and creates its normal new job. Do not silently reset job state or treat a project ID as source identity. Persisted durable job-source lineage across tabs would require a separate job contract/migration; not included implicitly. Conservatively label resumed jobs unverified on reload.

### 3.6 Persistence/API choice and privacy

**Recommendation: a narrowly scoped RPC migration is needed for durable saved-fingerprint comparison across devices. No new column is needed.** Client-only comparison against summary or a local account/project record can be safe if it never claims saved identity, but cannot fulfill cross-device comparison of the existing saved fingerprint because load omits it and save cannot write it (section 1.1). Do not hide a fingerprint in source_metadata or caption_document: both whitelists reject it and that would change their formats.

Propose a new versioned save helper/public wrapper accepting the existing snapshot plus nullable validated sourceFingerprint, storing summary/fingerprint/document/title atomically under the same owner + expected-revision lock, no-op and overflow rules. Owner-only load/GET includes the nullable validated identity; list/dashboard/Duplicate responses do not. Extend coordinator equality, uncertain-write reconciliation and copy/export exclusions deliberately: persistence compares identity; copy-draft remains caption/settings data without file identity by default. Preserve 2 MiB document / 4 KiB summary limits; bound identity separately (proposed <=4 KiB with exact v1 keys, finite safe values and lower-case hash) and update the HTTP envelope allowance only by an explicitly reviewed bound if necessary.

The migration is additive in new RPC signatures, not purely behavior-additive overall: the legacy save entry point must not leave a stale fingerprint associated with changed source metadata. Recommend retain its signature for old tabs, but have it clear fingerprint atomically whenever source summary changes, preserving it for caption/title-only saves; all writes still advance the same row revision. New and legacy entry points must share validation/locking semantics and precise ownership/ACL checks. This is an explicit proposed change to the 5D save contract, not approval to edit its historical migration. Compatibility, no-op behavior when clearing identity, old callers and Duplicate drift-guard/catalog expectations need contract tests and owner review. No new browser table/column grants, broad schema grants or exposed private tables; private definer/public invoker patterns remain. New RPC names/signatures and a real migration filename must be fixed in Part 2A before implementation; no filename is invented here.

If the owner chooses **no migration**, scope 5E down explicitly: retain server summary only, keep newly established fingerprint locally under account/project, compare only on that device, mark every other-device/legacy case unverified, and never describe it as durable saved-project identity. This avoids changing the save RPC but is not equivalent functionality.

Privacy: only bounded descriptive metadata and the owner-approved identity may leave the device. No paths, handles, object URLs, samples, source video or cloud thumbnail/export. Fingerprints are correlatable identifiers, not anonymous data or authorization tokens: do not log them, expose global lookup/matching endpoints, put them in URLs/analytics/list DTOs or compare against other users' projects. Return them only after the same owner lookup and no-store contract; existing auth/Origin/Fetch-Metadata/cache rules apply to mutations (`lib/projects/projectHttp.ts:5-22,120-130`; document route `app/api/projects/[projectId]/document/route.ts:19-38`). Server validation limits shape, not truth of a client-supplied fingerprint. Cross-account DB isolation and leak prevention still need 5G proof.

### 3.7 Failure and edge-case matrix

| Case | Proposed handling |
| --- | --- |
| Permission denied/revoked; no handle/API | Keep unavailable state; direct-gesture Retry access then ordinary picker. No looping prompt. |
| File moved/deleted/locked | Safe unreadable/reselect copy; distinguish permission vs unavailable where browser error allows. Don't promise reliable locked-file diagnosis; keep saved identity/captions. |
| Very large file | Hash bounded samples; cancel/timeout and ignore stale probe results; lazy waveform after acceptance. Recommend no new arbitrary reconnect byte quota in 5E; offer convert/smaller-file guidance and define measured time/resource policy in 5G. Existing transcription quota unchanged. |
| Unsupported codec/audio/rotation | Preserve probe's conversion guidance and four-minute rule. Test display dimensions/rotation separately; never force unsupported media via Use anyway. |
| Same name, different content | Sample mismatch -> explicit replacement. Name alone never establishes probable/exact identity. |
| Re-encoded/remuxed/renamed source | Re-encode/remux may mismatch bytes; deliberate confirmation and timing review. Rename alone can match sampled identity. |
| Two tabs | Local attachments independent; durable metadata/identity changes use common expected revision and conflict UI. No broadcast automatic overwrite or cross-tab handle transfer. |
| Duplicate | Fresh project-local handle namespace absent and NULL fingerprint; copied summary is descriptive only (`MD:62-82`). Start unavailable; explicit confirmation even if user selects the parent's video. |
| Offline | Existing loaded draft/caption edits remain local; granted local handles may work only while the established session remains eligible. No cached page is a new server authorization proof; reopening owned pages offline is not newly promised. Pending saves retain unsaved status. |
| Sign-out/account switch during probe | Fence generation before all attachment, handle writes and save staging; discard candidate URLs/File refs; keep confirmed sign-out cancellation/failure behavior. |

## 4. Test plan and visual candidates (author later; none run/created here)

Unit: extend sourceFingerprint tests for sampling overlap, size boundaries, empty inputs, timestamp/name changes and unsupported versions; new pure sourceIdentity comparison tests for every precedence/tolerance boundary, same-name mutation, changed unsampled bytes caveat, rotation and malformed saved data. Test bounded identity decoding and exact keys, optional/null legacy identity, no local fields in DTOs, projection/equality/ACK reconciliation, old-save summary-change invalidation and CAS/no-op/overflow. Static SQL contracts cannot establish SQL execution.

Handle/reconnect unit tests: account/project keys; no automatic legacy-key adoption; missing IndexedDB; passive granted vs prompt (assert zero requestPermission); direct-click retry; denied/moved/locked errors; native picker cancellation and unsupported API fallback; stale generations before/after getFile/probe/hash/handle write; successful vs cancelled/failed sign-out and cross-tab session notification. Preserve existing granted/denied/picker cases in `lib/media/sourceHandleStore.test.ts:45-116`; change the old passive prompt expectation deliberately, not by deleting permission coverage.

Component: all states, saved/unsaved wording, subtitle/details, focus/Escape/Cancel/Pick another, retained captions/styles/history across every failure, no title rewrite or PUT after automatic recovery, explicit summary/identity save only, source-less cue/timing/SRT edits, keyboard media gates, Voice Sweep application enabled but media preview disabled, shorter-source outliers and export blocking, current File retained on cancel/bad replacement, pending probe sign-out fences, no recovery for unavailable/foreign projects. Extend the current EC persistence source tests (`components/editor/EditorClient.persistence.test.tsx:246-275`) and existing VideoStage/Transport/Timeline tests; never weaken caption-model or autosave tests.

Mocked browser: owned page load before any handle access; no UI/filename leakage for malformed/missing/foreign ID; desktop/mobile light/dark unavailable/editable captions; injected fake handles for passive grant and prompt-click retry; file-input fallback and drag-drop; matching rename, same-name mismatch, probable/unknown/NULL legacy and Duplicate; Cancel retains old media; shorter/longer replacement and all cues retained; delayed old job during replacement; old-audio retry warning; two-tab conflict, lost ACK, offline and sign-out during reconnect. Fake handles prove sequencing only, not browser permissions.

Proposed new production-CSP candidate names: `source-unavailable-{light,dark}-{desktop,mobile}`, `source-permission-needed-{light,dark}-{desktop,mobile}`, `source-compare-{probable,unknown,mismatch}-{light,dark}-{desktop,mobile}`, `source-timing-review-{light,dark}-{desktop,mobile}`: 24 candidates, each with the normal production/platform suffix. Capture authorized mocked states with frozen clock/network, awaited fonts/theme, mouse at (0,0), active-element blur and scroll reset. Review candidates before any baseline adoption.

Likely existing affected baselines: all 20 `persistence-{saved,saving,offline,failed,conflict}-{light,dark}-{desktop,mobile}` images if the new unavailable notice is shown; the eight `editor-{empty,loaded}-{light,dark}-{desktop,mobile}` shell images only if shared stage/timeline presentation changes (prefer scope the reconnect UI to owned projects); transport element crops only if media-disabled explanations alter that element. Projects and auth images should remain unchanged. These are predictions, not observed failures or permission to update PNGs. Existing conventions and scripts: `tests/project-persistence-visual.spec.ts:9-19,76-107`; `tests/visual-shell.spec.ts:15-20,38-90,93-159`; `package.json:18-21`. Keep names, thresholds and unrelated baselines untouched; review any actual difference separately.

Future checks: typecheck/lint, targeted then full env-safe Vitest (RUN_ opt-ins stripped, envDir:false, maxWorkers 2); boundary/encoding/secret guards; explicitly authorized mocked and visual runs with ports free and servers stopped. No current test result is implied by this plan.

## 5. Stage 5G proof limits

Offline tests cannot prove deployed owner/RLS/ACL isolation, SQL syntax/runtime/transaction behavior, concurrent source-binding saves, legacy-client invalidation, hosted body limits or near-cap JSONB byte behavior. Need owner-applied migration/catalog review and A/B/anon HTTP/RPC negatives; never claim a File hash authenticates ownership.

Real supported browsers/devices must verify transient user activation, permission persistence/revocation, serialized FileSystemFileHandle support, sandbox/private-mode IndexedDB, removed/moved/locked files, absent API fallback, cross-tab/account sign-out and browser profile sharing. Test actual H.264/audio variants, rotation/display geometry, duration rounding, re-encodes, changing files during reads, large-file probing/hash/waveform CPU/memory and responsiveness. A bounded sample hash cannot prove full-file equivalence; this remains an inherent limitation, not a test gate that can pass it away. No guarantee of durable unload saves, offline server authorization or automatic media recovery on every browser. Owner visual acceptance and keyboard/mobile accessibility remain separate from screenshot repeatability.

## 6. Proposed Part 2 split, allowlists and size

**2A - identity and atomic transport, then review.** Approximately 17-22 files, 700-1100 implementation/SQL lines plus 700-1100 tests; 3-4 focused engineering days including owner contract review. New `lib/media/sourceIdentity.ts` + test; new identity decoder or existing projectDocument + test; projectPersistenceServer/Client + tests; projectSaveCoordinator + tests; document HTTP reader/route + tests; new narrowly scoped migration, read-only verification and migration contract test; boundary tests as required; README/evidence. Reuse existing nullable column. Migration not applied by the author. Explicit allowlist must cover the legacy save compatibility change and future catalog signature/drift checks. No historical migration edits or new table write grants.

**2B - local recovery lifecycle, timing and UI.** Approximately 20-27 files, 900-1500 implementation/UI lines plus 1000-1500 tests/specs; 4-6 focused days plus owner/browser review. sourceHandleStore + tests; sourceProbe only for cancel/resource fencing + tests; new reconnect coordinator/hook + tests and small SourceReconnect/SourceComparison/SourceTimingReview components + tests; EditorClient + persistence tests; VideoStage/Transport/Timeline + affected tests; source-less SRT and timing integration tests; scoped append-only styles; mocked reconnect spec/fixtures, visual spec and minimal production match/ignore wiring if needed; README/evidence. Sign-out integration may require TopBar/useProjectPersistence and their tests strictly for lifecycle callbacks, without revisiting the separate text-link change. Any reducer/SRT/word-strip change needs a named allowlist entry and preservation tests before coding. No renderer/font/mapping/transcription executor refactor.

If too large, split 2B into local handle/lifecycle core and UI/specs. Resolve owner decisions and approve concrete file allowlists first; estimates are planning ranges, not delivery promises. A no-migration alternative would reduce 2A but changes the identity guarantee, so must be chosen explicitly rather than silently substituted.

## 7. Owner decisions - recommendations

1. **Durable identity or device-local only?** Recommend the narrow atomic RPC migration and owner-only load addition using existing source_fingerprint. It fulfills saved-project comparison across devices; local-only identity cannot. Approve legacy save clearing identity on summary changes and the revised merged contract, not direct table writes.
2. **Match and acceptance policy?** Recommend sampled exact match only for passive attach; probable/unknown/mismatch require the three-choice dialog. Use the duration tolerance in section 3.2; ignore name/lastModified as identity requirements. Re-encodes require confirmation. This avoids false confidence while allowing renamed files.
3. **Shared-browser retention?** Recommend versioned account/project keys, no automatic project-only key adoption, and erase that account's persisted handle/local-identity records on successful sign-out. Preserve files/captions and cancelled/failed sign-out behavior. Cross-session convenience yields to predictable shared-browser isolation.
4. **Shorter source?** Recommend explicit Keep all captions and review timing, logical editing extent independent of seek extent, export blocked until outliers are manually resolved; no automatic fit/trim/shift/delete. Permit source-less caption/SRT/timing editing with explicit logical bounds.
5. **Jobs after replacement?** Recommend no auto-application across a replacement generation, status/cancel retained, old-audio retry/result use explicitly warned and confirmed, and resumed jobs conservatively unverified. No job/cleanup/accounting mutation as a reconnect side effect and no new durable job-source schema in 5E.
6. **Reconnect limits?** Recommend preserve four-minute/codec admission and current transcription byte policy; add cancel/generation/time protection, not an unmeasured new general file quota. Establish browser performance limits with real 5G evidence before promising large-file behavior.

## 8. Risks, conflicts and audit checks

**HIGH:** wrong source identity claims; old-job callbacks overwriting preserved captions; shorter-media validation blocking unrelated edits; non-atomic identity/summary writes across tabs; cross-account handle recovery without current eligibility. **MEDIUM:** gesture-dependent permissions, stale legacy clients, sampled-hash blind spots, probe/resource pressure, sign-out races, privacy of persistent fingerprints and shared-browser storage. **LOW:** mobile notice/focus placement and inaccurate saved-state copy. Findings distinguish verified gaps from inferred risks in section 2.

Conflicts requiring explicit approval: 5D intentionally excluded fingerprint transport (`Test/evidence/phase5_stageD.md:86,274`); 5E may change that contract, but it is not a no-migration task if durable identity is required. Retaining all captions on a shorter source requires separating logical timing bounds from the current media-bound validation, rather than silently relaxing global document invariants. Retry without a File currently uses stored audio; do not rebrand it as transcription of the replacement. Stage A says authorize before recovery; current server page already does so, so the proposed fix is additional client/account/lifecycle guarding, not a claim that current normal navigation skips ownership. Voice Sweep is a template and should not be disabled wholesale as though it performs source analysis.

No expansion into 5F cleanup-safe Delete, retention, alerts, cloud source storage, retained cloud thumbnails/exports, billing or business quotas. No old evidence, code, test, migration, snapshot or configuration is changed. Initial status was empty; only this new report is staged/committed. Verification for this docs-only task: citation paths/ranges checked from current source, `git diff --check`, and final changed-path/commit inspection. NOT RUN: tests/typecheck/lint, servers, browsers/Playwright, PNG generation, SQL/catalog queries, Supabase CLI, live database/provider/email calls, migration application, deployment and push. The only permitted commit contains this evidence file.


## Stage 5E Part 2A - source identity and atomic transport

2026-10-28, Asia/Colombo. Starting HEAD `2288ff0`, initial `git status --short` empty. Owner accepted decisions 1-6 and explicitly reversed 5D's exclusion of fingerprint transport. The original Part 1 text above is unchanged. This part implements contracts only, not reconnect UI, account-scoped handles, permission behavior, timing review or job-source fencing; those remain 2B. No historical migration, verification asset or security migration test was edited.

### Approved allowlist and actual scope

Declared before edits: new sourceIdentity module/test; one new migration, one new verification SQL and phase5SourceIdentityMigration.test.ts; projectDocument, projectPersistenceServer/Client, projectSaveCoordinator and projectDocumentHttp plus their existing tests; existing document route/test; append-only this evidence. Actual: 17 files, all within that list. The document route implementation already delegates to the updated decoder/repository and needed no change; its existing tests were extended. No README path was added to the allowlist or changed.

- `lib/media/sourceIdentity.ts`, `lib/media/sourceIdentity.test.ts`.
- `supabase/migrations/20261028100001_phase5_stage_e_source_identity.sql`.
- `supabase/verification/phase5_stage_e_readonly.sql`.
- `lib/security/phase5SourceIdentityMigration.test.ts`.
- `lib/projects/projectDocument.ts`, `lib/projects/projectDocument.test.ts`.
- `lib/projects/projectDocumentHttp.ts`, `lib/projects/projectDocumentHttp.test.ts`.
- `lib/projects/projectPersistenceServer.ts`, `lib/projects/projectPersistenceServer.test.ts`.
- `lib/projects/projectPersistenceClient.ts`, `lib/projects/projectPersistenceClient.test.ts`.
- `lib/projects/projectSaveCoordinator.ts`, `lib/projects/projectSaveCoordinator.test.ts`.
- `app/api/projects/[projectId]/document/route.test.ts`.
- `Test/evidence/phase5_stageE.md` (this section only).

### Final RPC signatures and migration review

New pair, exact argument order (the last JSONB is nullable fingerprint):

- `project_private.save_owned_project_v2(p_project_id uuid, p_expected_revision integer, p_document jsonb, p_document_schema_version integer, p_title text, p_source_metadata jsonb, p_source_fingerprint jsonb)`.
- `public.save_owned_project_v2(p_project_id uuid, p_expected_revision integer, p_document jsonb, p_document_schema_version integer, p_title text, p_source_metadata jsonb, p_source_fingerprint jsonb)`.

Both return `TABLE(revision integer, updated_at timestamptz, changed boolean)`. Private is postgres-owned SECURITY DEFINER; public is SECURITY INVOKER; both have empty search_path. Exact function EXECUTE is revoked from PUBLIC/anon/authenticated then granted to authenticated only. No new table/column/schema grant, column, policy or exposed schema. The new helper independently checks non-null auth.uid and owner-filtered row lock before revision/identity diagnostics. Existing document shape, 2 MiB JSONB-text cap, summary validation, no-op, overflow and strict expected-revision behavior are preserved; identity participates in the same atomic comparison/update (`new migration:56-176`). Identity validation is exact v1 keys, <=4096 UTF-8 JSONB bytes, safe finite numeric ranges, discrete rotation, bounded codec strings and lowercase SHA-256; this is shape validation, not proof of the client's source.

Compatibility signatures retained:

- `project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)` is replaced in this NEW migration only. It owner-locks the row, retains the fingerprint if source summary is equal, clears it if source summary differs, then delegates to v2 under that same transaction/row revision (`new migration:179-196`).
- `public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)` is unchanged and still delegates through that private compatibility helper. Caption/title-only legacy writes preserve identity; source-summary changes clear it atomically. No-op does not advance revision; every actual write does.

Preflight hashes all eight existing create/rename/save/Duplicate private/public bodies to detect unauthorized changes, although only the private legacy save body is replaced. It accepts that helper's reviewed old/new hashes for reruns and checks the exact new pair's hashes when present; owner, security mode, empty path, executors, private-schema usage and absence of direct project writes/private table access fail closed. A five-second lock timeout and SHARE ROW EXCLUSIVE project lock preserve the reviewed migration style. No historical SQL file is rewritten.

The local filename-only CLI command produced `20261028092900_phase5_stage_e_source_identity.sql`, earlier than the already committed `20261028100000` migration. The empty generated file was renamed to the next ordered timestamp `20261028100001_phase5_stage_e_source_identity.sql` before authoring. The CLI help/filename commands touch tracked `supabase/.temp/cli-latest`; it was restored with git restore before committing, and status confirmed no other .temp file changed. No remote Supabase command was run.

**NOT APPLIED.** Owner applies the migration before deploying clients that send an explicit sourceFingerprint. The new SELECT-only verification returns exactly ONE jsonb result covering ten function signatures, exact security/ACLs, current/expected body hashes, unexpected executors/private functions, private tables, direct table/column writes, RLS and exposure settings. NULL exposure settings still require owner confirmation. This supersedes the older 5C/5D final-state inventories: running those alone after 5E flags the authorized v2 additions and changed legacy private save hash. Their SQL and tests remain untouched.

### Identity and transport behavior

`lib/media/sourceIdentity.ts:17-71` validates v1 or null, treats unsupported saved versions as unknown rather than coercing them, and compares unusable -> mismatch/exact -> probable -> unknown. Exact means sampled equivalence only. Duration tolerance is max(0.05,min(0.25,savedDuration*0.001)), with a floating-point roundoff allowance at the boundary; size/hash and technical dimensions/rotation/codecs must match. Rotation is accepted only in normalized 0/90/180/270 form (no double dimension swap). Filename/lastModified never establish identity. Missing fingerprint plus matching duration/dimensions (and saved container, when present) can yield probable, never exact. Definite sample mismatch never falls back to descriptive similarity.

Owned load still uses the existing session client and id+owner lookup; it now selects and validates source_fingerprint (`lib/projects/projectPersistenceServer.ts:15-16,35-65`). Unsupported saved versions are returned as null/unknown; malformed v1 becomes safe backend failure. No new load RPC/global matching endpoint exists. List/dashboard/Duplicate DTOs are untouched and omit identity. GET's existing auth/cache composition returns the nullable identity through the repository; PUT accepts the one optional new field. Omission invokes legacy save; explicit null/v1 invokes v2 (`projectDocument.ts:356-391`; `projectPersistenceServer.ts:71-85`). Duplicate/escaped JSON members are still rejected before parsing erases them. The original 2 MiB +16 KiB HTTP envelope remains sufficient for the separately bounded identity/summary/title; document and summary caps are unchanged.

Coordinator equality, immutable sent snapshots and owned-GET reconciliation after a 409 include fingerprint (`projectSaveCoordinator.ts:58-77,125-129,175-185,387-400`). Existing editor callers omit it until 2B: caption/title edits preserve the loaded binding; changed source summary clears it; hydration does not dirty the project. Fingerprint-only edits are dirty, and a server snapshot with different fingerprint cannot acknowledge a lost write merely because captions match. Legacy fixtures/callers may omit the optional TS field; real owned repository loads supply validated null/v1. Platform HTML 413 is too-large without attempting JSON parsing or treating it as an uncertain write (`projectPersistenceClient.ts:117`).

No fingerprint enters caption_document or persistedProjection, URLs, list DTOs, diagnostics or analytics. The current conflict panel copies Unicode caption text and downloads SRT, not a JSON SaveDraft (`components/editor/ProjectConflictPanel.tsx:19-32`); it was not edited. Tests assert serialized caption documents exclude identity. This part adds no JSON-export feature and no source bytes/paths/handles/object URLs to any saved snapshot. Existing 5D HTTP authentication, ownership, non-enumeration, Origin/Fetch-Metadata and no-store contracts are retained.

### Verification and counts

Typecheck and lint PASS. Final targeted run including four repository guards: 12 files / 362 passed (348 contract/transport tests plus 14 guard cases). Full env-safe Vitest: 172 files passed / six skipped (178), 2,429 passed / 54 skipped / zero failures; 2,484 reported total, 99.70s. Counts are copied as emitted. All Vitest calls removed every RUN_ opt-in, set Vite envDir:false, run:true/watch:false and maxWorkers:2. Encoding/committed-secret/client-server/Auth-stub guards are unchanged.

New cases: identity 36; new migration contract seven; document decoder ten; HTTP envelope two; repository six; client three; coordinator six; document route nine: **79 new, zero deleted, zero added/removed skips**. The clean starting code already had the separate top-bar consolidation of four redundant cases (2,350 passing, as recorded in the preceding task); this stage did not remove those tests. Relative to this brief's 2,354 reference, final delta is **+75 passing / zero skip delta**; relative to that starting code it is +79. Existing assertions were preserved except the load-column expectation gained source_fingerprint. Initial new test failures caught the decoder envelope whitelist still rejecting the new field; it was corrected, and all final targeted/full tests pass. Two new SQL-text test matcher issues (END IF matching and comment punctuation) were corrected without weakening existing tests.

Local SQL execution was attempted with the installed PostgreSQL 17 initdb in an isolated temp directory, but failed before cluster/server startup: `share/postgres.bki` is missing from that installation. No existing database/service was used, no SQL was executed, and no PostgreSQL server was started. There is no working existing SQL runtime harness in the repository; the verificationSqlSyntax test is static. Therefore migration execution, rerun idempotency, live ACL/RLS behavior, locking/CAS races, rollback/no-op semantics and the merged catalog result are **NOT PROVEN**. Static checks verify the authored text only. This limitation does not mark the migration applied or imply owner approval of SQL runtime behavior.

Final allowlist/prefix and whitespace checks confirm only the 17 paths above changed, the original Part 1 evidence is byte-preserved, historical migrations/5C/5D verification/security tests and all PNG/config/UI/editor/job files are unchanged. Commit split: identity module/test (`b4ec6e6`); migration/verification/static contracts (`3581ae6`); transport/coordinator/route tests (`1f48a40`); this evidence in a separate final commit. No push.

NOT RUN: browser/Playwright/spec discovery, server/build, PNG capture/update, remote Supabase, SQL/catalog execution (local initialization failed), migration application/db push, live transcription/provider tests, email, deployment or push. No real env file was opened/read/printed. Account-scoped handles, source-replacement/timing UI, permission prompts and job-source lifecycle fencing are explicitly NOT IMPLEMENTED in 2A. Owner/5G still must verify hosted SQL/runtime, permissions/exposure, multi-tab races, privacy boundaries and actual browser/media behavior.


### Follow-up - public-wrapper service-role preflight allowance

2026-10-28. Owner-reported live finding: the migration attempt failed with PROJECT_EXISTING_FUNCTION_DRIFT. All eight existing functions passed body hash, owner, empty search_path and security-mode checks; the four public wrappers had EXECUTE for postgres, service_role and authenticated, while private functions had exactly postgres + authenticated and anon had no access. This agent did not query the live catalog. The owner attributes public service_role grants to Supabase defaults.

The migration preflight and merged 5E verification now permit service_role only where p.pronamespace is public, including the new public.save_owned_project_v2 wrapper. Private functions still reject service_role; anon, PUBLIC and every other extra executor remain rejected everywhere. No function body, hash, GRANT, REVOKE or historical verification file changed. Added static predicate truth-table tests cover public/private/other schemas, service_role, anon, PUBLIC, other roles and the existing allowed roles; frozen-body tests also protect the three reviewed new/changed function hashes. These are static tests, not PostgreSQL runtime proof.

Earlier verification audit: phase5_stage_c_readonly.sql:8-14 and phase5_stage_d_readonly.sql:28-39 check authenticated/anon/PUBLIC without a service_role extra-executor rejection, so public service_role does not fail those function checks (they do not prove an exact private executor set either). phase5_stage_d_duplicate_readonly.sql:120-125 explicitly flags all executors beyond postgres/authenticated for both Duplicate functions, so it DOES flag service_role on public.duplicate_owned_project. All three files remain untouched and superseded by the merged 5E verification for this authorized state.

Follow-up verification: typecheck and lint PASS; targeted migration contracts plus four repository guards: five files / 33 passed (19 migration cases +14 guard cases). Full env-safe Vitest: 172 files passed / six skipped (178); 2,441 passed / 54 skipped / zero failed, 2,496 reported total, 64.60s. Delta from Part 2A: +12 passing, zero deleted tests, zero skip delta. RUN_ opt-ins were removed, envDir:false, maxWorkers:2. Function bodies/hash lists/grants/revokes were compared with the prior commit and remain unchanged; exact four-file scope and append-only evidence checks PASS. Migration remains NOT APPLIED; live catalog/SQL execution, browser/Playwright, deployment and push NOT RUN. No real env file was opened.


## Part 2B - sign-out cookie follow-up (separate Auth commit)

Owner-approved additional allowlist: app/auth/actions.ts and its existing test; lib/supabase/server.ts and new lib/supabase/server.test.ts. Before changing Auth implementation, eight offline tests using the REAL installed @supabase/auth-js 2.117.2 and injected fetch established that network exceptions and HTTP 500/503 return an error but still remove the local session; 204/401/403/404 succeed and also remove it. No real network/Auth endpoint was used. This explains the mocked browser failure where an unsuccessful logout cleared cookies and Next redirected away from the accepted local media.

A separate createSignOutClient factory buffers all SSR cookie writes in a private shadow store. Only the signOut server action uses it; createClient and the login, proxy/refresh, recovery and invite adapters remain unchanged. Returned network/5xx errors or thrown SDK errors discard the whole pending batch. Success, including already-invalid 401/403/404, validates the complete accumulated batch before synchronously committing every cookie deletion, with no asynchronous interleaving. Tests cover multiple setAll batches, complete success, each already-invalid status, network/5xx failures, thrown errors, and an invalid later cookie that must produce zero response writes. Existing action test cases/assertions are retained, with mock wiring for the separate factory and an additional factory-isolation case. SIGN_OUT_FAILED and the editor failure copy are unchanged. Next cookie behavior on Vercel, including response delivery and hosting failures, is UNPROVEN offline; no live Auth suite was run.

Owner clarification: auth invalidation (including another tab's sign-out or a rejected session) is fencing ONLY, never confirmed-success handle erasure. The reconnect integration retains accepted File/object URL and stored handles during sign-out start and failure/Stay; fresh account plus owned-project authorization is mandatory before recovery resumes. Only this tab's successful sign-out callback releases accepted media and erases this account's handles. These integration changes belong to the separate reconnect/UI commit, not this Auth commit.

Verification at this follow-up: typecheck and lint PASS; Auth premise/buffer/action plus reconnect lifecycle/hook target: 50 passed in four files. Full env-safe Vitest: 178 files passed / six skipped (184), 2,510 passed / 54 skipped / zero failures (2,565 reported total), 152.97s; +69 passing versus the 2A-follow-up baseline 2,441, zero deleted tests and zero skip delta. All RUN_ opt-ins removed, envDir:false, maxWorkers:2. The reconnect browser spec then passed all 22 cases, including failed sign-out retaining handles/media and successful cleanup scoped to this account. Its keyboard/mobile focus-return case failed once earlier and passed an isolated run, then this complete run: recorded as INTERMITTENT, with no retries or loosened assertions. The earlier suite emitted 18 passed / two failed; the focused two-case run emitted one passed / one failed (the remaining failure exposed SDK cookie clearing). The UI defers focus restoration until after native dialog removal; the assertions are unchanged. Full final 2B verification and visual findings will be appended separately.


## Part 2B - local reconnect lifecycle, timing review and UI

### Owner state, final allowlist and commit split

Owner reports migration 20261028100001 applied and verified after the 2A preflight follow-up; this agent did not independently verify hosted state. This part used local mocked transport only, touched no migration/verification SQL and applied nothing. Starting HEAD was 1bc2d2c with a clean working tree and baseline 2,441 passed / 54 skipped. The requested concrete allowlist, state transitions and preservation plan were sent before implementation. The owner subsequently approved the separate four-file Auth addition documented above, and clarified that session invalidation is fencing only.

Final allowlist versus actual: exactly these 40 source/test/config/evidence paths changed; no undeclared source file was needed. The four new Auth paths are app/auth/actions.ts, app/auth/actions.test.ts, lib/supabase/server.ts and lib/supabase/server.test.ts. Generated screenshots below are review candidates only and are excluded from every commit.

- `Test/evidence/phase5_stageE.md`
- `app/auth/actions.test.ts`
- `app/auth/actions.ts`
- `app/styles.css`
- `components/editor/EditorClient.persistence.test.tsx`
- `components/editor/EditorClient.tsx`
- `components/editor/SourceComparison.test.tsx`
- `components/editor/SourceComparison.tsx`
- `components/editor/SourceReconnect.test.tsx`
- `components/editor/SourceReconnect.tsx`
- `components/editor/SourceTimingReview.test.tsx`
- `components/editor/SourceTimingReview.tsx`
- `components/editor/SrtImportControl.test.tsx`
- `components/editor/SrtImportControl.tsx`
- `components/editor/Timeline.test.ts`
- `components/editor/Timeline.tsx`
- `components/editor/TopBar.test.tsx`
- `components/editor/TopBar.tsx`
- `components/editor/VideoStage.test.tsx`
- `components/editor/VideoStage.tsx`
- `components/editor/useSourceReconnect.test.tsx`
- `components/editor/useSourceReconnect.ts`
- `lib/media/sourceFingerprint.test.ts`
- `lib/media/sourceFingerprint.ts`
- `lib/media/sourceHandleStore.test.ts`
- `lib/media/sourceHandleStore.ts`
- `lib/media/sourceProbe.test.ts`
- `lib/media/sourceProbe.ts`
- `lib/media/sourceReconnect.test.ts`
- `lib/media/sourceReconnect.ts`
- `lib/supabase/server.test.ts`
- `lib/supabase/server.ts`
- `playwright.config.ts`
- `playwright.production.config.ts`
- `tests/project-persistence-2b2.spec.ts`
- `tests/project-persistence.spec.ts`
- `tests/source-reconnect-visual.spec.ts`
- `tests/source-reconnect.spec.ts`
- `tests/support/projects-fixtures.ts`
- `tests/support/supabase-auth-stub.mjs`

Commits: core/handle/probe/fingerprint tests e73e8d3; separate sign-out cookie/Auth proof fix 6665811; UI/editor integration and lifecycle follow-up tests ce1c0da; specs/fixtures and match/ignore wiring cc44b98; this final evidence is the fourth planned reconnect commit. The UI commit includes the callback freshness and invalidation-only fencing refinements to the new coordinator. No amend, rebase or push. No README file was changed: this appended section is the requested evidence/README record.

### State and preservation contracts

- Unavailable: captions/styles/SRT/timing remain editable; Reconnect/picker available; playback, real seeking, frame manipulation and MP4 export unavailable. Empty owned documents explicitly use a two-second new-cue edit range, not an invented video length.
- Checking: reauthorize account and owned editable project before handle lookup/probing; show Cancel inspection; fence stale authorization, file/probe/fingerprint completions. Abort and timeout dispose the probe input. Candidates allocate no object URL until accepted.
- Permission-needed: passive recovery only queries permission. Retry access invokes requestPermission synchronously inside the user event, before awaiting reauthorization; denial offers the normal picker. Unsupported File System Access uses the file input through the same comparison path.
- Comparison: the 2A compareSourceIdentity function is the only classifier. Saved/picked filename, duration, dimensions, container and rotation/codecs are shown; absent values read Unknown. No paths, raw hashes or handles appear. Cancel retains accepted media; Pick another re-enters inspection; Use this file anyway explicitly binds. Passive exact sampled equivalence attaches without changing title, summary, fingerprint, document or dirty/save state; no verified-source claim is made.
- Timing-review: all cue and word extents are checked before binding a shorter source. Cancel/Pick another remain available. Keep all captions attaches without trimming, shifting or deleting anything, displays unresolved timing and disables MP4 export/out-of-range seeking. Warning entries jump to caption text; retiming/removing outliers clears the warning. A longer video extends real duration only.
- Attached: accepted File/object URL stay local. Logical document bounds are max(cue and word extent, accepted media duration); real seek/export bounds remain distinct. Playback keyboard handlers use the media gate. Voice Sweep remains a template. Local no-project seek behavior is preserved, including selecting a caption immediately after choosing a file.
- Session-ended: rejected authorization, invalidation or another tab's sign-out cancel probes and block recovery/media actions, but do NOT erase handles or release accepted media as successful cleanup. Sign-out start discards pending candidates but retains accepted File/URL; failure resumes only after fresh valid account and owned-project checks. Stay leaves everything intact. This tab's confirmed successful sign-out releases accepted media and clears only its account prefix; a handle write completing after success is also removed. Disposal/account/project remount releases accepted resources without erasing persisted handles. Error states retain captions and offer another local choice.

Handle keys are v2:<encoded account>:<encoded project>; legacy project-only keys are never searched/adopted automatically and have a deliberate Forget legacy local access action. Duplicate has a fresh key and starts unavailable. Successful cleanup does not delete another account's handle records. Browser handles are the only persisted local source data; no separate local identity record is introduced. Accepted in-memory identity/File/URL references are released on successful cleanup/disposal; the server's saved fingerprint is project metadata and remains intact on sign-out.

Fingerprint duration rounds to three decimal places before comparison/persistence, with the existing 2A duration tolerance retained. The file summary uses that rounded duration and a safe fallback display name for metadata-unsafe filenames. Confirmed source binding updates summary and fingerprint together without changing captions/title.

Exact source-bind save path: EditorClient supplies sourceFingerprint explicitly; useProjectPersistence sends the existing PUT /api/projects/<owned-id>/document with expectedRevision plus the immutable document/title/summary/fingerprint snapshot. The existing 2A repository selects public.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb), delegating to its private v2 helper. New editor code does NOT call the legacy six-argument save path. Passive exact recovery sends no PUT. Offline/401/409 retain the local draft and association, and do not rebase or retry against a new revision. Reload latest performs the existing full reload, reauthorization and comparison. Copy captions/SRT/document JSON exclude source identity, File, handles and object URLs.

No document-model, reducer, command, range-timing or WordStrip implementation changed. Timeline and SRT receive explicit logical bounds; SRT parsing/normalization preserves document-only timing beyond the unavailable/shorter media. Preservation tests cover complete caption/word data, timing review, retiming, source-less editing/SRT and seek gating; existing tests remain in place. Existing sentinel-only job replay is retained. Explicit binding advances a local job generation, fences late completed results and pending offers, and requires the old-audio confirmation before applying older results with timing checks. Prior submitted-audio jobs remain visible as unverified; retry is disabled after replacement with an explanatory title. No reconnect side effect cancels/deletes jobs, reservations, storage, cleanup or accounting.

### Offline verification, failures and browser results

Typecheck, lint and git diff --check PASS. Final targeted Vitest including real SDK proof, adapter/action tests, media/identity/editor tests and all four unchanged repository guards: 20 files / 204 passed. Final full env-safe Vitest: 178 files passed / six skipped (184), 2,513 passed / 54 skipped / zero failures (2,568 reported total), 116.12s. Delta versus 2A/follow-up: +72 passing, zero deleted tests, zero skip delta. Every run stripped RUN_ opt-ins, used envDir:false and maxWorkers:2. Guard files/allowlists were not edited.

Mocked functional coverage is 146 distinct cases across source reconnect (22), projects (17), persistence (10), persistence 2B-2 (9), editor-shell (54), login (17) and recovery (17), all observed passing after the corrections below. New reconnect spec passed a complete 22-case run. The first existing-suite run emitted 104 passed / three failed / 17 not run: (1) a dark word-strip playhead image exposed an early local seek suppressed by the new gate; local behavior was restored without changing the spec or baseline; (2) persistence 2B-2 saw a transient browser SyntaxError/login timeout; its full nine-case rerun passed without an assertion change; (3) the persistence upload locator matched the new and old hidden inputs. The new picker now uses its own scoped class, preserving the existing input selector, and the existing persistence case adds the required explicit source confirmation. No assertion was removed. The affected rerun covered all 22 reconnect cases, both persistence suites and the dark word-strip assertion: 42/42 passed. Existing login/recovery/projects and the other 53 editor-shell cases passed in the original run. The keyboard/mobile focus failure remains recorded as INTERMITTENT in the Auth follow-up above, with its isolated and later full-spec passes; no retries or relaxed thresholds were added.

Production-CSP visual invocation ran the new candidate spec plus recovery, persistence, projects and visual-shell, workers=1, NO update flag: 90 passed / 20 failed, all failures being the persistence screenshot expectations below. Per suite: source candidates 24/24 captured; recovery 24/24; projects 24/24; visual-shell 18/18; persistence 0/20 matching the old images. The development editor-states gallery additionally passed 4/4 report-only. Existing editor-shell visuals, including the corrected dark word strip, pass after the isolated correction. No tracked baseline file changed.

The first production visual attempt was interrupted after the new visual cases exposed the HTTP-stub/CSP incompatibility. Production CSP intentionally permits HTTPS Supabase origins, not the local HTTP stub. installSourceVisualAuthBridge in the test fixture intercepts ONLY the SDK's exact local Auth GET user lookup and forwards it through Playwright's Node request to the same local stub, preserving SDK response validation. Other browser requests and application CSP remain unchanged. It is used only by the new visual spec; functional browser tests use the real local HTTP SDK lookup/CORS. This is an explicit visual mock, not proof of hosted CSP/Auth behavior. A duplicate session-ended status line found during visual inspection was removed. The complete visual invocation then captured all new states. No retry setting or screenshot threshold was changed. Next's existing runners automatically load other .env.local values into the owner's test process while overriding the public Supabase URL/key to the local stub; this agent did not manually open/read/print any real env file.

### Visual review inventory - PENDING owner approval

The 20 differing TRACKED editor/persistence expectations are listed exactly below. Differences include the new owned-source panel, document-only SRT availability/logical duration and resulting layout; these old persistence baselines also contain the previously pending Projects text-link removal. That removal predates this task and was not changed here. Baselines remain untouched; expected/actual/diff artifacts are in test-results/project-persistence-visual-*/. No other final tracked visual expectation differed. The initial interrupted run is retained outside Git at the owner's TEMP/ captiondeck-5e-2b-visual-initial directory.

- `tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-dark-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-dark-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-light-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-light-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-dark-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-dark-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-light-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-light-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-dark-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-dark-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-light-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-light-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-dark-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-dark-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-light-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-light-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-dark-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-dark-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-light-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-light-mobile-production-csp-win32.png`

The following 24 NEW PNGs are untracked, unstaged and uncommitted in tests/source-reconnect-visual.spec.ts-candidates/. A contact sheet was inspected for local QA; it is not owner visual approval. Mobile comparison content scrolls within the existing dialog. All candidates remain PENDING owner approval:

- `source-compare-mismatch-dark-desktop-production-csp-win32.png`
- `source-compare-mismatch-dark-mobile-production-csp-win32.png`
- `source-compare-mismatch-light-desktop-production-csp-win32.png`
- `source-compare-mismatch-light-mobile-production-csp-win32.png`
- `source-compare-probable-dark-desktop-production-csp-win32.png`
- `source-compare-probable-dark-mobile-production-csp-win32.png`
- `source-compare-probable-light-desktop-production-csp-win32.png`
- `source-compare-probable-light-mobile-production-csp-win32.png`
- `source-permission-needed-dark-desktop-production-csp-win32.png`
- `source-permission-needed-dark-mobile-production-csp-win32.png`
- `source-permission-needed-light-desktop-production-csp-win32.png`
- `source-permission-needed-light-mobile-production-csp-win32.png`
- `source-timing-review-dark-desktop-production-csp-win32.png`
- `source-timing-review-dark-mobile-production-csp-win32.png`
- `source-timing-review-light-desktop-production-csp-win32.png`
- `source-timing-review-light-mobile-production-csp-win32.png`
- `source-unavailable-dark-desktop-production-csp-win32.png`
- `source-unavailable-dark-mobile-production-csp-win32.png`
- `source-unavailable-light-desktop-production-csp-win32.png`
- `source-unavailable-light-mobile-production-csp-win32.png`
- `source-unresolved-timing-dark-desktop-production-csp-win32.png`
- `source-unresolved-timing-dark-mobile-production-csp-win32.png`
- `source-unresolved-timing-light-desktop-production-csp-win32.png`
- `source-unresolved-timing-light-mobile-production-csp-win32.png`

### Limits, protected paths and NOT RUN

Real File System Access prompts/permissions, native persisted handles, large/deleted/moved files, real cross-tab/session races, actual provider/storage behavior, live SQL/RLS and real cookie delivery on Vercel remain UNPROVEN offline and belong to Stage 5G. The real SDK proof uses in-memory storage and injected fetch; the browser Auth scenario uses the local stub. Neither establishes live revoke/cookie behavior. Offline tests do not establish hosted deployment readiness or owner visual acceptance.

NOT RUN: live Auth/transcription/provider suites; live Supabase/catalog/SQL queries; Supabase CLI; migration apply/db push; real email; large-file/native-handle acceptance; deployment or push. No tracked PNG, migration, verification SQL, guard/allowlist, shared token, document/renderer model or Projects text-button implementation changed. Only config match/ignore gained the new candidate visual spec; no timeout/project/threshold was changed. Final server teardown and port checks must show 3000, 3100 and 54329 clear. Expected final git status is ONLY the untracked 24-image candidate directory; all source/spec/evidence changes are committed.

Final confirmation: original pre-2B evidence prefix preserved; no SQL or tracked PNG diff; exactly 24 untracked candidate PNGs. All task servers exited and ports 3000, 3100 and 54329 are clear. Post-evidence repository guards: four files / 14 passed.


## Stage 5E UI polish

2026-10-28. Starting HEAD 4165bda was clean; the owner had committed the 24 earlier source candidates. Code/tests commit: c8a0aa6. The source banner is now a compact status toolbar using existing tokens, success/warning/neutral dots, caption-size copy and small actions; desktop checks enforce 44-48px, with two flex rows on mobile and accessible full text retained when the secondary description ellipsizes. Checking, permission, session-ended, Cancel/focus return, comparison and timing review remain covered. The submitted-audio notice has only a scoped caption-size/secondary-text class: its exact wording and condition are unchanged.

The only coordinator logic change is part A: after eligible recovery, an additional non-blocking, generation-checked project-only key lookup exposes legacyHandle. Remove old saved access reauthorizes, rechecks existence and generation, clears only that project-only key, then hides the action and announces Old saved access removed with role=status. Clear failure shows fixed error copy and keeps the action; missing/ineligible/stale outcomes never claim success. Tests cover successful removal preserving accepted media/account keys, absent keys, errors, rejected authorization and stale detection/eligibility/clear completions. Existing exact lookup assertions now account for the deliberate extra old-key read. All prior cases/assertions remain covered. Reconstruction of the coordinator against starting HEAD confirms no changes outside A; EditorClient differs only by the notice class; the old CSS prefix is preserved byte-for-byte apart from Git line-ending normalization. Save, sign-out, auth, source comparison, media/job fencing and recovery decisions are unchanged.

The stated allowlist was eleven paths, and actual changes are exactly the ten code/test paths below plus this append-only evidence file. No extra file was needed; no config, guard/allowlist, SQL or tracked PNG changed.

- `app/styles.css`
- `components/editor/EditorClient.persistence.test.tsx`
- `components/editor/EditorClient.tsx`
- `components/editor/SourceReconnect.test.tsx`
- `components/editor/SourceReconnect.tsx`
- `lib/media/sourceReconnect.test.ts`
- `lib/media/sourceReconnect.ts`
- `tests/source-reconnect-visual.spec.ts`
- `tests/source-reconnect.spec.ts`
- `tests/support/projects-fixtures.ts`
- `Test/evidence/phase5_stageE.md` (this appended section only)

Typecheck, lint and git diff --check PASS. Targeted editor/coordinator/hook/security Vitest: 20 files / 183 passed; explicit final repository guards: four files / 14 passed. Full env-safe Vitest: 178 files passed / six skipped (184), 2,527 passed / 54 skipped / zero failures (2,582 reported total), 85.85s. Delta from the prior 2,513 baseline: +14 passing (nine coordinator and five component cases), zero deleted tests and zero skip delta. RUN_ opt-ins were stripped, envDir:false and maxWorkers:2 throughout. Mocked Playwright functional suites: 149/149 passed, +3 old-access cases, covering source reconnect, projects, both persistence suites, editor-shell, login and recovery; no retries or loosened assertions. The previously recorded intermittent focus failure is not erased from earlier evidence; its unchanged keyboard/mobile case passed in this task's complete run.

Visuals were report-only, workers=1, with no update flag. Initial production run: 90 passed / 20 persistence screenshot mismatches, comprising 48 polish captures, 24 projects and 18 visual-shell passes. Inspection caught an undefined radius token rendering the new dot square; it was replaced with the existing --r-sm token. The affected source/persistence rerun then produced 48 captures / 20 persistence mismatches (2.0m), with all desktop toolbar height assertions passing. The editor-states gallery additionally passed 4/4. Existing editor-shell visual assertions passed within the 149-case functional run. The same 20 tracked persistence expectations below differ; projects, visual-shell and editor-state expectations match. The persistence images retain previously pending 5E/Projects-link differences as well as this bar redesign; they are NOT updated or approved here. Actual/expected/diff artifacts remain under test-results/project-persistence-visual-*/.

Candidate inventory: 48 NEW polish-source-* PNGs were added under tests/source-reconnect-visual.spec.ts-candidates/, all UNTRACKED, UNSTAGED and UNCOMMITTED. None of the 24 earlier committed source-* candidates was changed, removed, regenerated or staged. This extends the directory from 24 to 72 images. New states include attached, unavailable, permission-needed, checking, session-ended, old access visible, removal confirmation and the audio notice, plus comparison/timing views, each light/dark and desktop/mobile. A contact sheet and representative full-size images were inspected for local layout QA; all 48 remain PENDING OWNER APPROVAL. New capture paths use the polish prefix specifically to protect the earlier tracked images.

<details>
<summary>Exact tracked expectations that differ (20; files unchanged)</summary>

Directory: tests/project-persistence-visual.spec.ts-snapshots/

- `persistence-conflict-dark-desktop-production-csp-win32.png`
- `persistence-conflict-dark-mobile-production-csp-win32.png`
- `persistence-conflict-light-desktop-production-csp-win32.png`
- `persistence-conflict-light-mobile-production-csp-win32.png`
- `persistence-failed-dark-desktop-production-csp-win32.png`
- `persistence-failed-dark-mobile-production-csp-win32.png`
- `persistence-failed-light-desktop-production-csp-win32.png`
- `persistence-failed-light-mobile-production-csp-win32.png`
- `persistence-offline-dark-desktop-production-csp-win32.png`
- `persistence-offline-dark-mobile-production-csp-win32.png`
- `persistence-offline-light-desktop-production-csp-win32.png`
- `persistence-offline-light-mobile-production-csp-win32.png`
- `persistence-saved-dark-desktop-production-csp-win32.png`
- `persistence-saved-dark-mobile-production-csp-win32.png`
- `persistence-saved-light-desktop-production-csp-win32.png`
- `persistence-saved-light-mobile-production-csp-win32.png`
- `persistence-saving-dark-desktop-production-csp-win32.png`
- `persistence-saving-dark-mobile-production-csp-win32.png`
- `persistence-saving-light-desktop-production-csp-win32.png`
- `persistence-saving-light-mobile-production-csp-win32.png`

</details>

<details>
<summary>Exact new unstaged candidate filenames (48)</summary>

Directory: tests/source-reconnect-visual.spec.ts-candidates/

- `polish-source-attached-dark-desktop-production-csp-win32.png`
- `polish-source-attached-dark-mobile-production-csp-win32.png`
- `polish-source-attached-light-desktop-production-csp-win32.png`
- `polish-source-attached-light-mobile-production-csp-win32.png`
- `polish-source-audio-notice-dark-desktop-production-csp-win32.png`
- `polish-source-audio-notice-dark-mobile-production-csp-win32.png`
- `polish-source-audio-notice-light-desktop-production-csp-win32.png`
- `polish-source-audio-notice-light-mobile-production-csp-win32.png`
- `polish-source-checking-dark-desktop-production-csp-win32.png`
- `polish-source-checking-dark-mobile-production-csp-win32.png`
- `polish-source-checking-light-desktop-production-csp-win32.png`
- `polish-source-checking-light-mobile-production-csp-win32.png`
- `polish-source-compare-mismatch-dark-desktop-production-csp-win32.png`
- `polish-source-compare-mismatch-dark-mobile-production-csp-win32.png`
- `polish-source-compare-mismatch-light-desktop-production-csp-win32.png`
- `polish-source-compare-mismatch-light-mobile-production-csp-win32.png`
- `polish-source-compare-probable-dark-desktop-production-csp-win32.png`
- `polish-source-compare-probable-dark-mobile-production-csp-win32.png`
- `polish-source-compare-probable-light-desktop-production-csp-win32.png`
- `polish-source-compare-probable-light-mobile-production-csp-win32.png`
- `polish-source-legacy-access-dark-desktop-production-csp-win32.png`
- `polish-source-legacy-access-dark-mobile-production-csp-win32.png`
- `polish-source-legacy-access-light-desktop-production-csp-win32.png`
- `polish-source-legacy-access-light-mobile-production-csp-win32.png`
- `polish-source-legacy-removed-dark-desktop-production-csp-win32.png`
- `polish-source-legacy-removed-dark-mobile-production-csp-win32.png`
- `polish-source-legacy-removed-light-desktop-production-csp-win32.png`
- `polish-source-legacy-removed-light-mobile-production-csp-win32.png`
- `polish-source-permission-needed-dark-desktop-production-csp-win32.png`
- `polish-source-permission-needed-dark-mobile-production-csp-win32.png`
- `polish-source-permission-needed-light-desktop-production-csp-win32.png`
- `polish-source-permission-needed-light-mobile-production-csp-win32.png`
- `polish-source-session-ended-dark-desktop-production-csp-win32.png`
- `polish-source-session-ended-dark-mobile-production-csp-win32.png`
- `polish-source-session-ended-light-desktop-production-csp-win32.png`
- `polish-source-session-ended-light-mobile-production-csp-win32.png`
- `polish-source-timing-review-dark-desktop-production-csp-win32.png`
- `polish-source-timing-review-dark-mobile-production-csp-win32.png`
- `polish-source-timing-review-light-desktop-production-csp-win32.png`
- `polish-source-timing-review-light-mobile-production-csp-win32.png`
- `polish-source-unavailable-dark-desktop-production-csp-win32.png`
- `polish-source-unavailable-dark-mobile-production-csp-win32.png`
- `polish-source-unavailable-light-desktop-production-csp-win32.png`
- `polish-source-unavailable-light-mobile-production-csp-win32.png`
- `polish-source-unresolved-timing-dark-desktop-production-csp-win32.png`
- `polish-source-unresolved-timing-dark-mobile-production-csp-win32.png`
- `polish-source-unresolved-timing-light-desktop-production-csp-win32.png`
- `polish-source-unresolved-timing-light-mobile-production-csp-win32.png`

</details>

NOT RUN: live Supabase/Auth/provider tests, SQL/catalog queries, migration application, Supabase CLI, real native-handle/permission/race acceptance, real email, deployment, push or tracked-baseline updates. No real env file was manually opened/read/printed; the pre-existing Next runners automatically load env values while overriding the public Supabase endpoint/key to the local stub, as recorded earlier. Real browser storage failure modes and hosted behavior remain unproven offline. Task servers exited and ports 3000, 3100 and 54329 were checked clear. Expected final status: only the 48 new polish candidate PNGs untracked; code/tests and this evidence are committed separately.


## Editor layout

### Scope, audit and unchanged frame mapping

Started from clean 14910ee. Code/tests commit: **735460f**; this note is the separate second commit. UI only, offline, no migration or push. The concrete allowlist was stated before edits: editor presentation components and affected unit/browser tests, scoped append-only app/styles.css, new presentation menu components/tests, new tests/editor-layout.spec.ts and its untracked candidates, and this appended evidence. No renderer, export implementation, caption-position math, document/model/reducer, reconnect coordinator/hook, persistence/save/sign-out/job logic, SQL, auth, shared token or Playwright config changed. All 12 pre-existing named EditorClient handler initializers match the starting source exactly after CRLF normalization; VideoStage.tsx is unchanged. Original CSS and prior evidence prefixes are preserved.

Before changing application code, the local DOM/CSS audit used the checked-in portrait tests/fixtures/sample.mp4 (1080x1920), an empty owned-project fixture, light/dark, and four viewports. The hidden video source element is display:none and has a 0x0 rendered DOM box; the visible video and captions are painted together on the canvas. At 1920x930, the stage was 1540x459, its centered container about 355.72x427, but the canvas was 355.72x632.38 with y=43.31 while the stage started at y=130. Thus the canvas actually extended above and below the stage and was clipped, rather than the full frame being visible.

Cause: components/editor/styles.css:328-358 sets stage overflow:hidden, a centered container with max-height:100%, and canvas max-height:68vh plus fixed 9/16 aspect ratio. object-fit:contain was already present, but the canvas box was still taller than its available stage/container. Merely retaining contain did not fix that independent sizing. Original app/styles.css:366-406 also constrained the editor/body with hidden overflow. On mobile with the inspector open, the original main stage was only 32px wide and its canvas collapsed to 0x0.

Mapping is unchanged: VideoStage.tsx:69-70 sizes the canvas to videoWidth/videoHeight, paintFrame at line 85 paints video and captions into that same intrinsic output, and lines 160-164 normalize pointer coordinates against canvas.getBoundingClientRect(). The appended CSS now contains the ENTIRE canvas box in the available frame area with width/height:auto, intrinsic aspect ratio, max-width/max-height:100% and centered neutral stage bars. No extra internal letterbox or JavaScript coordinate transform was introduced; the rectangle used by pointer mapping remains the actual scaled canvas frame rectangle. Renderer/export/document hashes are not rewritten or normalized. A separate one-second source capture visibly confirms the whole portrait with its rendered captions; the paired geometry scenes use frame zero.

### Final presentation changes

- Attached media uses a compact header Video attached pill with the existing green status dot and Stays on this device tooltip. Its keyboard menu exposes Change video and Remove video; Remove old saved access appears only under the existing legacy-handle condition. Existing chooser/disconnect/forget handlers are reused. Remove video has a presentation-only confirmation; Cancel/close retains media, confirmation calls the existing removal handler and preserves captions. Checking, not connected, permission, session end, comparison/timing dialogs and full timing-warning banners remain. An attached outlier still has its full warning banner, with header actions available. Source comparison cancellation can return focus to the header trigger after reparenting, without changing coordinator state logic.
- EditorMenu uses native details/summary with explicit accessible pill naming, menu/menuitem semantics, menuitemcheckbox for Between two captions, arrows/Home/End, Enter/Space activation, Escape closing/focus return and outside-pointer/blur closing. The pill is portalled into TopBar's presentation slot; automatic recovery, saved File/object URL/handle ownership and auth paths are unchanged. No-project media uses the same header presentation and its existing file/removal handlers.
- Safe Zone is the same controlled checkbox and setSafeZone dispatch at the transport's right end. The former source-actions row is absent. Play/pause, seek, previous/next and their accessible names are unchanged.
- The Approximate word timing strip is absent. Its information is on the existing Word timing heading in WordStrip.tsx:398,414 as title and aria-description. Approximate selected words get that description; provider/manual words get Stored word timing rather than being mislabeled approximate. Empty selection retains the informational tooltip. No Word timing content/editing behavior was removed.
- The toolbar keeps count/duration inline and wraps where necessary; zoom, Add, +/-30ms, Split, Merge next, Duplicate, Delete, Start/End and Reset timing remain. From this caption to the end, Between two captions, Clear range and Shortcuts share Timing tools and retain their existing callbacks. Reset timing's reason is available as a tooltip plus the existing linked screen-reader text, without occupying a permanent extra row. Existing shortcut/drag/range math is unchanged.
- The stage flexes into remaining space with a token-derived 320px minimum; the desktop body has a bounded viewport allocation instead of expanding with a long caption list, and the inspector scrolls internally. Short windows may scroll rather than squeeze the frame. At <=760px the body stacks, main width is 100%, the stage stays >=320px, the inspector sits below with a bounded 60dvh allocation, controls wrap, and the header retains its full natural height so it does not overlap the stage/menu. All CSS additions are scoped to .cd-editor-root and use existing color/spacing/type tokens; existing CSS is untouched.

### Measured before and after (CSS pixels)

Matched empty owned-document scenes, attached portrait, both light/dark; dimensions agree across themes. The owner's reported roughly 240px case is not substituted for these independently measured scenes. Desktop nominal screen sizes use the requested usable viewport heights (930/650).

- 1920x1080 screen / 1920x930 viewport: stage 1540x459 -> 1540x570; canvas 355.72x632.38 (clipped) -> 307.13x546 (fully inside stage).
- 1440x900 viewport: stage 1060x429 -> 1060x540; canvas 344.25x612 (clipped) -> 290.25x516 (fully inside).
- 1366x768 screen / 1366x650 viewport: stage 986x179 -> 986x339; canvas 248.63x442 (clipped) -> 177.19x315 (fully inside); the page can scroll for the lower controls.
- Mobile 390x844 / <=760px breakpoint: stage 32x203 -> 390x320; canvas 0x0 -> 166.5x296 (fully inside). Header now occupies 95px in this owned scene instead of overlapping the main content.

A separate 1920x930 stress case uses 19 cues from real document producers and a selected caption with all timing fields/actions: stage **570px**, within the viewport and above the 520px target; it does not grow to the caption list's intrinsic height. Browser checks assert frame bounds, positive width, original aspect ratio and height minimums, Safe Zone interaction, menu keyboard/Escape/focus return, actual Change video chooser integration, range-menu actions, Shortcuts, removal confirmation and caption retention. The initial stress test exposed body expansion (1705px); the flex/sidebar bound above fixed it. Initial mobile tests exposed header overlap; flex:none on the header fixed it. No threshold/tolerance was added to conceal these issues.

The 16 paired comparison PNGs use sample frame zero, whose visible source is black in these captures. after-portrait-1920-light-frame1.png is an additional production-CSP no-project demo at one second with the full colored portrait and captions visible; its demo captions/title differ from the paired empty-owned scene, so it is supplementary visual proof, not a pixel-paired baseline comparison.

### Verification and truthful visual status

Final typecheck, lint, guards and git diff --check PASS. Final full env-safe Vitest: **187 files passed / 6 skipped (193), 2,751 passed / 54 skipped / zero failures (2,806 runner-reported total), 95.06s**. Delta from 2,741/54: **+10 passing, zero deleted, unchanged skips**. New coverage is three EditorMenu, four SourceVideoMenu and three word-timing-description cases. Final targeted UI/boundary/guard set: **13 files / 144 passed**. RUN_ opt-ins were stripped, envDir:false, maxWorkers:2. Existing assertions/coverage remain; moved controls use their new role/location. No retries or relaxed snapshot options are used.

The initial 10-spec mocked run collected 135 cases: **128 passed / 7 failed** (10.6m). Six were screenshot comparisons (timeline/waveform light/dark, export-options light/dark); one functional legacy-action test still queried the old outside-menu button. Its updated test opens the pill menu, uses the menuitem, reopens the menu before asserting absence and keeps every account-record preservation assertion. A subsequent complete layout/source rerun passed **34/34** (9 new layout cases plus 25 source cases, 2.2m); the other 77 non-visual cases passed in the initial run. Thus all **111 distinct functional checks** passed across the broad run and affected rerun, not a falsely reported fresh 135/135 image run. The golden MP4 export functional case also passed all nine resolution/quality combinations with video/audio checks; no exporter was changed. The final title-only description refinement adds provider/manual precision coverage and cannot change pixels with the cursor away.

Final embedded visual rerun (editor-shell + export-options, grep visual): **18 passed / 6 screenshot differences / 24 total**, 68.50s. The two export-options images are additional observed drift: expected 620x564, actual 620x560, with footer action placement differing. Export dialog/exporter source and its existing CSS rules were not changed; this run does not independently establish whether that drift predated the task. They are retained separately for owner review, with no attempt to change unrelated export styles or promote those images.

Production-CSP report-only run: **14 passed / 72 screenshot differences / 86 total**, 303.44s; no non-screenshot failures. Breakdown: persistence 0 pass/20 differences; source 6 pass/42 differences; visual-shell 8 pass/10 differences. No update flag, new tolerance, snapshot rename, baseline deletion or promotion was used. The source visual spec retains the old full-banner height assertions for full-banner states and asserts the compact header pill for attached/audio-notice states.

The two transport tests stop at their first differing empty-transport screenshot. Their six later scrubber images were therefore captured separately against the same local production-CSP runner, themes, 1440x900 viewport and 0/50/100 positions, without weakening those original assertions. Each seek value still matches its percentage within 0.01. Pixel/dimension comparison shows all six scrubber baselines differ: 804x36 -> 712x36 because the transport now includes Safe Zone. These are candidates only.

### Exact tracked baselines with differing renders - PENDING owner approval

84 names total: 42 source, 20 persistence, 16 visual-shell/transport/scrubber, four timeline/waveform and the two additional export-dialog snapshots. This is a list of observed baseline differences, not tracked-image changes: git diff for tracked PNGs is empty. The full machine-readable baseline-to-candidate mapping is tests/editor-layout-candidates/changed-baselines.json. Actual PNGs are under tests/editor-layout-candidates/visual-diffs/ with the exact baseline-relative path below; no image is staged or committed.

- `tests/editor-shell.spec.ts-snapshots/timeline-dark-win32.png`
- `tests/editor-shell.spec.ts-snapshots/timeline-light-win32.png`
- `tests/editor-shell.spec.ts-snapshots/waveform-dark-win32.png`
- `tests/editor-shell.spec.ts-snapshots/waveform-light-win32.png`
- `tests/export-options.spec.ts-snapshots/export-options-dark-win32.png`
- `tests/export-options.spec.ts-snapshots/export-options-light-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-dark-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-dark-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-light-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-light-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-dark-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-dark-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-light-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-light-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-dark-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-dark-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-light-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-light-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-dark-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-dark-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-light-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-light-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-dark-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-dark-mobile-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-light-desktop-production-csp-win32.png`
- `tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-dark-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-dark-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-audio-notice-dark-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-audio-notice-dark-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-audio-notice-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-audio-notice-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-checking-dark-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-checking-dark-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-checking-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-checking-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-compare-mismatch-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-compare-mismatch-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-compare-probable-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-compare-probable-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-access-dark-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-access-dark-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-access-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-access-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-removed-dark-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-removed-dark-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-removed-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-removed-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-permission-needed-dark-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-permission-needed-dark-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-permission-needed-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-permission-needed-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-session-ended-dark-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-session-ended-dark-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-session-ended-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-session-ended-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-timing-review-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-timing-review-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unavailable-dark-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unavailable-dark-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unavailable-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unavailable-light-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-dark-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-dark-mobile-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-light-desktop-production-csp-win32.png`
- `tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-light-mobile-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/editor-empty-dark-desktop-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/editor-empty-dark-mobile-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/editor-empty-light-desktop-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/editor-empty-light-mobile-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/editor-loaded-dark-desktop-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/editor-loaded-dark-mobile-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/editor-loaded-light-desktop-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/editor-loaded-light-mobile-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/scrubber-0-dark-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/scrubber-0-light-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/scrubber-100-dark-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/scrubber-100-light-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/scrubber-50-dark-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/scrubber-50-light-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/transport-empty-dark-production-csp-win32.png`
- `tests/visual-shell.spec.ts-snapshots/transport-empty-light-production-csp-win32.png`

### Exact before/after comparison candidate names

All under tests/editor-layout-candidates/, untracked and unstaged. There are 17 comparison/supplementary PNGs plus 84 baseline-render candidates = **101 PNGs**. JSON reports/mappings in that directory are also untracked diagnostics.

- `after-portrait-1366-dark.png`
- `after-portrait-1366-light.png`
- `after-portrait-1440-dark.png`
- `after-portrait-1440-light.png`
- `after-portrait-1920-dark.png`
- `after-portrait-1920-light-frame1.png`
- `after-portrait-1920-light.png`
- `after-portrait-mobile-dark.png`
- `after-portrait-mobile-light.png`
- `before-portrait-1366-dark.png`
- `before-portrait-1366-light.png`
- `before-portrait-1440-dark.png`
- `before-portrait-1440-light.png`
- `before-portrait-1920-dark.png`
- `before-portrait-1920-light.png`
- `before-portrait-mobile-dark.png`
- `before-portrait-mobile-light.png`

### Actual files and commit boundary

Code/tests commit 735460f contains exactly these 19 paths; this append-only Test/evidence/phase5_stageE.md note is the only path in the second commit. Optional existing tests that did not need changes were run unchanged.

- `app/styles.css`
- `components/editor/CaptionTimingEditor.tsx`
- `components/editor/EditorClient.tsx`
- `components/editor/SourceReconnect.test.tsx`
- `components/editor/SourceReconnect.tsx`
- `components/editor/Timeline.behavior.test.tsx`
- `components/editor/Timeline.tsx`
- `components/editor/TopBar.tsx`
- `components/editor/Transport.tsx`
- `components/editor/WordStrip.tsx`
- `components/editor/WordStrip.test.tsx`
- `tests/editor-shell.spec.ts`
- `tests/source-reconnect-visual.spec.ts`
- `tests/source-reconnect.spec.ts`
- `components/editor/EditorMenu.test.tsx`
- `components/editor/EditorMenu.tsx`
- `components/editor/SourceVideoMenu.test.tsx`
- `components/editor/SourceVideoMenu.tsx`
- `tests/editor-layout.spec.ts`

Existing 12 named EditorClient handler bodies and VideoStage's intrinsic canvas/coordinate code were checked unchanged after CRLF normalization. No lib/captions, lib/renderer, lib/export, sourceReconnect coordinator/hook, persistence/save, sign-out/auth, transcription/job, SQL/migration, config, token or tracked PNG change is present. The root source-confirmation/removal presentation reuses those existing actions. Initial unit/browser failures were corrected in the layout, accessible naming or new control locators, not by deleting tests, retrying failures away or loosening assertions. The selected-keyboard test clears its active range before testing native Shortcuts-dialog Escape, preserving the existing range Escape behavior; pointer/drag coverage remains in existing unchanged tests.

NOT RUN: live services/Auth/provider/Supabase tests, SQL/catalog execution, migrations, Supabase CLI, deployment, push, tracked-baseline updates/promotion, real-device/native-picker/permission acceptance and hosted proof. The existing local Next runners automatically load env files while overriding public Supabase settings to the local test stub; no .env.local or Test/.env was manually opened/read/printed and no runner was modified. Real cookie/provider/storage guarantees are not inferred from this UI work. All task servers exited and ports 3000/3100/54329 were checked clear. Expected final git status: only tests/editor-layout-candidates/ untracked; source/tests and this note committed separately. All visuals remain PENDING owner approval.
