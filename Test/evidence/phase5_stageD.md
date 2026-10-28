# Phase 5 Stage D - Part 1: persistence audit and plan

2026-10-28, Asia/Colombo. Audited HEAD: `eaf10f4`; initial working tree clean. **DOCS ONLY; NO IMPLEMENTATION OR TEST EXECUTION.** Only this document is created. AGENTS.md and CLAUDE.md were read first; no real env file was opened. All contracts, defaults, file lists and estimates below are proposals for owner approval, not deployed functionality.

## 1. Authority and evidence limits

Scope authority is `Test/evidence/phase5_stageA.md:131-137,175-178,185-195,280-282`: owned persistence, separate edit/schema revisions, committed-state autosave, visible stale-tab conflict with reload/copy, and no silent overwrite/auto-merge. Read `Test/evidence/phase5_stageC.md:231-333` as the implementation amendments to its original proposal: RPC-only create/rename, 100-project cap, Duplicate deferred, Delete disabled, /editor login default, and explicit fresh-editor/no-saving copy. The current request moves Duplicate and the destination cutover into 5D; it does not enable Delete or source identity/reconnect work reserved for 5E/5F.

**Owner-supplied state:** 5A/5B/5C and their reviewed migrations are live at https://cosmetics-caption-deck.vercel.app. This agent did not independently inspect production, applied migration parity, catalog permissions or hosted settings. No cloud source-video/export storage and no new business quotas/rate limits beyond the 100-project cap are proposed. Payload bounds below are validation/resource bounds, not billing or transcription quotas.

Migration shorthand in citations resolves to these exact paths:

- **M0:** `supabase/migrations/20261003000000_phase2_schema.sql`.
- **M5A:** `supabase/migrations/20261027052751_phase5_stage_a_foundations.sql`.
- **M5C:** `supabase/migrations/20261027113758_phase5_stage_c_project_mutations.sql`.

Component citation shorthand resolves as follows: `EditorClient.tsx`, `TopBar.tsx`, `StyleInspector.tsx` and `LegacyCaptionInput.tsx` are under `components/editor/`; `SignOutButton.tsx` is under `components/auth/`. A citation beginning with just a colon continues the immediately preceding file path.

Installed Next guidance consulted: `node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md:15-22` and `node_modules/next/dist/docs/01-app/02-guides/data-security.md:58-66`, supporting server-side authorization/minimal DTOs and client-side interaction state. Supabase/Postgres skill guidance informed the proposed RPC/ACL design; operational/query/CLI steps were not run. Earlier audit findings are historical: 5A already repaired page ownership, and 5C already revokes direct browser INSERT/UPDATE; do not re-report those old HIGH findings as current demonstrated leaks (ownership and grant evidence: sections 2.1 and 2.4 below).

## 2. Current state against the ten requested items

### 2.1 Owned load exists only as an ownership gate

`app/editor/page.tsx:14-33` verifies the page user, rejects array parameters, checks the supplied project and maps missing/foreign denial to notFound before rendering EditorClient. `lib/projects/projectAccessServer.ts:9-38` uses a cookie-backed session client with UUID checking, explicit id/owner_id selection and BOTH predicates. It does not load the document/title/metadata. Current project list DTOs deliberately omit caption_document (`lib/projects/projectServer.ts:9-10,24-43`).

The client starts a local title and source/media state, then initializes a new document for a supplied project ID (`components/editor/EditorClient.tsx:124-139,202-211`). A no-ID editor instead uses prototype cues (`:104-122`). New rows use the exact legacy `{}`/NULL-schema empty sentinel, draft status and row version 1 (`M5C:53-69`). Existing DB checks allow that sentinel and distinguish positive row revision from optional positive document schema version/agreement (`M5A:106-120,146-152`).

### 2.2 No persistence coordinator; several kinds of present changes

The reducer owns `past/present/future` separately from video duration/notices (`lib/captions/commands.ts:111-124,333-349`). Validated commits replace present and manage history/coalescing (`:470-504`); undo/redo restore snapshots (`:1510-1530`). Selection and zoom also replace present without an undo entry; video-duration changes do not (`:1476-1507`). Thus neither present-reference changes nor history length alone identify a persistent edit.

Range/word previews produce a temporary render document outside present (`components/editor/EditorClient.tsx:255-270`). VideoStage pointer movement previews locally and pointer-up commits once (`components/editor/VideoStage.tsx:125-147`). Style sliders can dispatch coalesced present updates during pointer interaction (`components/editor/StyleInspector.tsx:296-322`). No save-state, unload handler, flush transport or project autosave coordinator was found in the current app/components/lib inventory.

### 2.3 Format validator is reusable, but not a JSON decoder

The format constant is **17**; the document contains cues, style, position, highlighting, word timing, transition, grouping, safe-zone and view fields (`lib/captions/document.ts:24,220-232`). The factory supplies a complete empty current document (`:534-553`). `migrateProjectDocument` accepts a typed union of versions 1-16/current and stamps the current version on supported legacy conversions; it is not permission to cast arbitrary JSON or newer versions into that union (`:380-422`).

`validateDocument(document: ProjectDocument, videoDurationMs)` assumes nested types and checks placement/style/timing/IDs/word bounds/overlaps (`:787-893`). It is not a complete runtime shape, version, text-type, key or byte-size validator and can throw on malformed nested JSON. The reducer supplies known duration or a maximum-cue-end fallback (`lib/captions/commands.ts:410-420`). Export/text-length warnings are a separate policy (`lib/captions/textLimits.ts:1-4,27-41`); do not turn persistence into a new truncation/export gate.

### 2.4 Existing atomic writes cover create and rename only

5C create serializes by owner advisory lock, counts all owned projects and inserts the empty row; rename locks an owned row before comparing projects.version, preserves a same-title/current-revision no-op and rejects overflow (`M5C:53-98`). There is no save-document or Duplicate RPC/route in the inventoried project surface. Wrappers/helpers have exact signature grants; direct authenticated table AND column INSERT/UPDATE are revoked (`M5C:100-124`). 5A preserves owner SELECT/RLS, denies browser DELETE and gives no direct service_role project UPDATE (`M5A:224-240`). New save must extend that RPC-only model, not restore broad table writes.

### 2.5 Small-body HTTP/client utilities cannot simply become save transport

The existing reader rejects nested data and stream-bounds small mutations to 4096 bytes (`lib/projects/projectHttp.ts:24-25,49-91`). Its Origin rule rejects cross-site metadata, accepts explicit request-origin/bounded Host matches and allows missing/null Origin only with same-origin metadata; X-Forwarded-Host is not used (`:10-22`). projectHandler wraps verified auth and reapplies private/no-store plus both CDN headers after handled failures (`:111-130`). Browser adapters currently cover list/create/rename, with no-store, same-origin credentials, JSON, AbortSignal and a 401 signal (`lib/projects/projectClient.ts:38-73,75-111`). No full-document transport or conflict-recovery load exists.

### 2.6 No persistence conflict UI; job resume is not project loading

The latest-job route verifies the user and independently filters project and latest job by owner; its privileged client is confined to that existing server boundary (`app/api/transcription/projects/[projectId]/latest-job/route.ts:28-48,62-100`). The client reads that route, parses a completed result or polls an active job (`lib/transcription/client.ts:639-681`); related sessionStorage keys concern transcription idempotency, not editor saves (`:209-261`).

Editor resume runs once per project. It skips a completed replay when the CURRENT cue count is positive; otherwise applyTranscriptionResult can load cues, with a separate manual-timing confirmation (`components/editor/EditorClient.tsx:766-821`). This currently prevents some overwrites but cannot distinguish a deliberately saved empty document from a never-edited empty sentinel. A saved Remove All, or an empty local edit made while a job resolves, can lose intent if emptiness alone permits replay. The load/save and job-resume race must be designed together.

### 2.7 Duplicate is absent and now belongs to 5D

Current cards expose Rename and disabled Delete only (`components/projects/ProjectCard.tsx:48-58`); repository/client mutation adapters expose create/rename only (`lib/projects/projectServer.ts:45-71`; `lib/projects/projectClient.ts:95-111`). 5C's implementation explicitly deferred Duplicate (`Test/evidence/phase5_stageC.md:235-246,278-292`). The earlier 5C proposal to omit source metadata is superseded by this request: 5D duplicates the bounded source SUMMARY but still excludes media, jobs, cleanup and fingerprint state.

### 2.8 Login and recovery destinations still target /editor

Three general defaults are /editor: sanitizer fallback (`lib/auth/redirectTarget.ts:1-37`), authentication-action default (`app/auth/actions.ts:14-17`) and LoginForm default (`components/auth/LoginForm.tsx:32-36`). The sanitizer separately preserves safe relative intents and rejects external/protocol-relative/backslash/control/invalid/auth-loop targets. Recovery/invite use a separate PASSWORD_FLOW_DESTINATION and Continue to editor copy (`lib/auth/passwordState.ts:3,52`; `components/auth/SetPasswordForm.tsx:99-108`). Tests contain default/fixed-editor assertions (`lib/auth/redirectTarget.test.ts:6-37`; `tests/login-shell.spec.ts:125-150`; `tests/auth-recovery.spec.ts:153-162`).

### 2.9 Delete explanation is visible but not programmatically linked

`components/projects/ProjectCard.tsx:55-58` renders a disabled Button followed by readable explanation, without aria-describedby/id linkage. Add that association with useId per card; do not enable Delete, add an endpoint or alter its text.

### 2.10 Header and source attachment require deliberate integration

TopBar's title input changes local state, and its required hasCaptions prop controls a blanket "not saved" Projects warning (`components/editor/TopBar.tsx:11-24,59-65,121-154`; `components/editor/EditorClient.tsx:880-898`). Brand navigation is another real link (`TopBar.tsx:45-57`); shared account sign-out does not currently consult unsaved state (`components/auth/AccountMenu.tsx:78-81`; `SignOutButton.tsx:9-26`). Native beforeunload alone cannot guard those client-side exits.

Source probing stores local media/fingerprint and overwrites the local title with the filename; automatic handle recovery calls the same path (`components/editor/EditorClient.tsx:447-486`). Probe metadata includes codecs/rotation/decodability beyond the proposed summary (`lib/media/sourceProbe.ts:13-23`); fingerprint data is separate (`lib/media/sourceFingerprint.ts:13-24`). 5D must not let automatic reattachment silently rename a loaded project, save browser paths/handles or imply that source identity has been validated; fingerprint comparison remains 5E.

## 3. Owned load, format and persisted snapshot contract

Propose a server-only persistence DAL that verifies UUID and queries the session client with id + verified owner in ONE full-row lookup: id, title, caption_document, document_schema_version, version, source_metadata, updated_at and status only. Replace the page's ownership-only lookup with this equivalent owned load, preserving generic missing/foreign/malformed 404, array denial, auth-before-data and real backend-error handling. Keep the old helper/tests intact for other consumers. No select-star/admin client/job join, shared data cache or caption content in list DTOs.

Return a discriminated load result:

- **Legacy empty:** caption_document is exactly `{}` and document_schema_version is NULL. Initialize createProjectDocument(), loaded title and bounded metadata at the row revision. This is a CLEAN baseline; do not autosave hydration just to replace the sentinel. The first actual user edit may save a complete format-17 empty/nonempty document and schema 17.
- **Current:** explicit schema 17 agrees with document.version 17, bounded runtime decoding succeeds, then validateDocument succeeds. Initialize createCaptionEditorState(loadedDocument) with empty past/future, retain loaded row revision separately, and never seed prototype captions for an owned project.
- **Recognized older 1-16:** explicitly decode that known version before invoking the existing migration helper, validate its current result and keep the conversion in memory. Do not write on load. The next user save upgrades the document/schema together under CAS; no schema version is used as a row revision.
- **Unknown/newer version, nonempty NULL-schema, version disagreement, malformed or oversized content:** show a non-editable error panel after ownership verification. Do NOT mount an editable EditorClient, coerce to 17, initialize a fresh document over it, run resume/transcription replacement or autosave. Offer Return to projects and, where safely bounded, owner-only raw document JSON download. Keep the stored row untouched. Backend failure uses a safe Retry boundary, not a fake empty document. These cases require compatibility/repair, not automatic clearing.

Canonical persisted snapshot: document plus valid project title and bounded source summary. Retain all caption text/word text, IDs, timing/provenance, styles, font/rendering SETTINGS, highlighting, transitions, safe-zone and grouping. Normalize only transient view fields selectedCueId=NULL and timelineZoom=1 in the persistence projection; fields stay present in the current format, but selection/zoom alone never dirty a project. This is a proposed view-preference choice requiring owner approval; do not alter reducer/renderer semantics. Notices, history, playhead/playback, selection range, preview documents, loading/progress, retry UI, local files/handles/URLs/blobs and rendered caption runs are excluded.

Metadata has only optional fileName (1-255 code points, no controls/path separators/URL), finite positive duration, integer positive width/height and an allowlisted container, with `{}` for unknown. Reuse the current summary bounds (duration <=86400, dimensions <=100000, container enum) as resource validation, not a new video quota (`lib/projects/projectState.ts:120-144`). Existing editor duration support remains unchanged (`lib/editor/editorShellState.ts:1-7`). Do not persist codec/decodability/rotation fields, paths, object URLs, fingerprints or source bytes in this new snapshot. Save preserves the existing fingerprint column; source-summary changes are informational, not proof it matches the local file. 5E must reconcile metadata/fingerprint identity before claiming reconnect validity. Automatic recovery must not enqueue title/source-summary updates; explicit user selection may update the bounded summary without silently deriving a new project title.

Unicode boundary: serialize only canonical reducer text. Legacy composition buffers/paste proposals and prepareLegacyRenderRuns/uni2fm results stay transient. Current input commits converted Unicode while render conversion lives on the rendering side (`components/editor/LegacyCaptionInput.tsx:45-94`; `lib/legacyFonts/rendering.ts:51-71`; `lib/legacyFonts/input.test.ts:78-94`). A string being valid Unicode does NOT prove it was not semantically FM-encoded ASCII: do not guess from Latin letters or globally run fm2uni/NFC over stored text. Preserve legitimate English, Sinhala, emoji and combining sequences. SRT backup reuses serializeCaptionCuesToUnicodeSrt, which emits cue.text, not rendered glyph runs (`lib/captions/srt.ts:341-346`).

## 4. Autosave coordinator and navigation state machine

Recommend a testable pure coordinator plus a thin editor hook, scoped to verified account/project and disposed on identity changes. Keep accepted server revision, last acknowledged canonical snapshot, latest committed snapshot/generation, ONE immutable in-flight snapshot and at most ONE newest pending snapshot. Never serialize history or queue every edit. No browser durable draft database, localStorage caption copy, receipts or background service worker is proposed.

1. Start only after a valid owned load has established a clean baseline. No-ID /editor remains a local unsaved workspace: show "Local editor - create a project to save" rather than Saved, do not auto-create a row or assign an arbitrary project ID. Recommend keep this behavior for explicit /editor links while the default moves to /projects.
2. Observe canonical committed present/title/explicit-summary changes, not rangePreview, wordPreview, canvas dragPosition, media/player frames or notice changes. Use cheap immutable references/field selectors first. Continuous sliders can update present while dragging, so defer snapshot capture/serialization while a pointer interaction is active; bridge pointer-up/cancel at the editor wrapper without changing timing/renderer models. Undo coalescing does not make intermediate frames safe to save. A cancelled preview must enqueue nothing.
3. Debounce **800ms** after the latest eligible committed edit and pointer interaction end. Debounce/coalesce serializes once per eligible drain, not on every React render/keystroke/frame. Keep at most the latest queued generation while a request is in flight; after ACK, update the revision and baseline for exactly the sent snapshot, then drain any newer pending one. An older ACK must never mark newer local changes Saved. Undo back to the acknowledged snapshot is clean; undo after an acknowledged edit is a new edit to save. No-op equality excludes transient fields and irrelevant JSON key order.
4. Save JSON/UTF-8 and retain a reference to its generation. Abort on disposal/account/project change and ignore stale callbacks. Aborting HTTP is NOT proof the server rolled back; do not reuse the old project revision after an ambiguous outcome without reconciliation.
5. Retry transient network/503 failures at most **twice**, after 1s then 3s while the same editor is alive; coalesce newer edits instead of replaying every stale snapshot. Pause automatic retry when offline, when input is invalid/oversized, on 401/404/409 or unsupported format. Retry manually remains available. navigator.onLine is a hint; successful HTTP acknowledgement is authoritative. No unlimited timer or new server rate limiter.
6. **Lost ACK:** keep the exact sent snapshot/revision. Before retrying an uncertain write, owned GET reads the current snapshot. If content/title/metadata equals the sent canonical snapshot, accept that server revision as the acknowledged baseline and keep later local edits dirty. If revision remains the expected revision, retry is safe. If the revision changed with different content, stop in Conflict. Never automatically adopt a newer revision then write a nonmatching local draft over it. This avoids receipts while preserving strict stale-CAS rejection.
7. State labels: **Saved** only when acknowledged baseline matches all committed current content, no in-flight/pending change, no invalid title or uncommitted input; **Unsaved changes** during debounce; **Saving** during a write; **Offline** when connectivity prevents save; **Save failed - Retry** after bounded failures/validation; **Conflict** after stale CAS. Use a polite status region for transitions and focused actionable error UI, not an announcement on every keystroke. A received 200 for an old generation is not Saved for a newer one.
8. Invalid editor title stays in the title field with an associated error; do not silently trim/change displayed input on every key or block local caption editing. Save the title/document/metadata atomically once title validation succeeds; never save captions while claiming an invalid title is also saved. The normalized title may be reflected after an acknowledged commit. Recommend editor title editing is enabled and shares the 5C rule (`lib/projects/projectState.ts:1-22`), with no separate concurrent rename request from that editor.

For controlled Projects/brand/sign-out exits, attempt a flush of the latest ELIGIBLE committed snapshot, allow up to a proposed 5 seconds, then navigate only if clean. On failure/conflict/pending invalid input, offer Stay, Copy/download unsaved work and explicit Leave without saving. Do not let a late ACK navigate after Stay or account change. Sign-out keeps its existing local-scope server action and failure semantics; add an optional pre-leave callback in shared menu/button integration so cancellation restores its pending state rather than leaving the button stuck. Dashboard usage omits that callback and remains unchanged.

Attach beforeunload only while there is unacknowledged work, conflict, invalid title or uncommitted legacy input. Native prompts have browser-controlled copy. Start best-effort normal flush on pagehide/visibility loss, but never promise it finishes. Browsers restrict unload/keepalive/beacon bodies (often around 64 KiB); a 2 MiB document cannot be guaranteed by sendBeacon or fetch keepalive. No synchronous unload XHR/chunking is proposed. A tab/process/device crash can lose unsaved in-memory changes; say so. Normal internal navigation needs the explicit guard because beforeunload does not cover every App Router transition.

LegacyCaptionInput's uncommitted FM composition is separate from present. Add a minimal pending/commit handshake, not DOM scraping: pending composition blocks a false Saved/unsafe leave, blur/explicit commit must produce the existing converted Unicode callback before flush captures a snapshot, and unrecognized input offers correction/cancel. Never serialize the raw buffer to "recover" it. Copy/download contains committed Unicode only, with a clear warning if uncommitted input remains. This integration must not change mappings, timing or renderer behavior.

## 5. Atomic save RPC, route and validation contract

### 5.1 Database save

Propose private definer + public invoker wrappers following 5C:

`save_owned_project(p_project_id uuid, p_expected_revision integer, p_document jsonb, p_document_schema_version integer, p_title text, p_source_metadata jsonb)` in public and project_private, same full signature. Title/metadata are included because one atomic snapshot must not compete with a separate editor rename operation.

Private helper: postgres-owned SECURITY DEFINER, empty search_path, qualified references, non-NULL auth.uid(), lock exactly the row with id + owner_id=auth.uid(). Missing/foreign return identical PROJECT_NOT_FOUND before revision/conflict diagnostics. Validate positive bounded integer expected revision; stale revision ALWAYS conflicts, including same-content stale attempts. On matching revision validate the current supported schema/version agreement, document object, size and bounded title/metadata. Compare JSONB document + normalized title + projected metadata + schema for no-op: unchanged returns the same revision/updated time with changed=false. Otherwise atomically update those four snapshot fields and projects.version=version+1; existing trigger owns updated_at. At max int, exact no-op can succeed, changed content returns REVISION_OVERFLOW without writing. Preserve owner/created/status/fingerprint/jobs/accounting/cleanup. Return only `{revision, updatedAt, changed}`, not caption text or internal rows. No upsert or implicit project creation.

Recommend **2,097,152 bytes (2 MiB)** for document UTF-8 JSON. Enforce compact request-document size in Next AND canonical JSONB-text UTF-8 size inside SQL, not character count or pg_column_size alone. Those representations need not have identical byte counts (JSONB spacing/numeric representation); near-boundary input may pass transport but fail the authoritative SQL cap. Return DOCUMENT_TOO_LARGE with the draft retained; never truncate or promise JS/SQL byte-count equivalence. Source-summary JSON gets its own 4 KiB resource bound; title uses existing 120-code-point rules. No new quota/rate limit or receipt table.

**CHECK decision:** existing global object/schema-agreement/positive-revision constraints suffice initially (`M5A:117-120,146-152`). Recommend no new table-wide 2 MiB CHECK now: legacy/unknown oversized rows must remain readable for repair, and a new global cap could unexpectedly block unrelated existing rename operations. Enforce the size and new-write contract in save/Duplicate helpers; document that trusted owner/service operations are not a universal table-level size guarantee. If the owner demands a global CHECK, require a separate count-only compatibility preflight and explicit remediation policy, never a silent rewrite. No new project column, index, table or cascade change is needed for baseline save.

### 5.2 Runtime validation placement and bypass limits

Next owns full semantic decoding: bound body/depth; reject invalid UTF-8, duplicate keys, arrays/non-object roots, missing/unknown structural fields, unsafe/non-finite numbers and invalid text/ID types; recognize format BEFORE migration; decode the supported version; apply the existing migration/validateDocument functions without changing them. Check complete nested styles/cues/word/provenance shapes, known enum/font values and stable IDs. UTF-8 strings must be valid Unicode scalar sequences (reject lone surrogates/NUL); preserve text exactly, with no legacy renderer conversion. Do not reject a committed document solely because a separate export-length warning exists or "fix" it by splitting/truncating.

With no attached source, use the existing duration policy: validate finite end times first, derive the maximum cue end (or zero for empty), then call validateDocument; don't require a local File to save. If a recognized saved source duration is present, enforce its bounds visibly rather than moving cues. Source identity itself is not verified by this metadata; no new media validation policy or fingerprint comparison is introduced.

SQL additionally enforces ownership/CAS, JSON object/version agreement, coarse current-document root/array/required-key/type checks, byte limits and title/metadata whitelist. Comprehensive TypeScript semantic validation should not be reimplemented as a divergent PL/pgSQL renderer/timing engine. **Authenticated callers can invoke public RPCs directly**, bypassing the Next route; therefore SQL checks are mandatory and every load must defensively decode again. A structurally acceptable but semantically invalid direct-RPC document must produce the owned read-only error on load, never crash/execute in the editor. Do not claim route validation is an unbypassable DB semantic guarantee. Full SQL semantic parity or a server-only RPC execution model would be a larger owner decision, not an implicit service_role grant.

### 5.3 HTTP and browser adapters

Propose **GET and PUT `/api/projects/[projectId]/document`**. GET returns owned load status, document/title/summary, row revision, schema and updated time for explicit Reload latest and uncertain-save reconciliation. PUT accepts exactly `{expectedRevision, document, documentSchemaVersion, title, sourceMetadata}`. It uses a NEW bounded nested-JSON reader: total body cap 2 MiB + 16 KiB envelope, document cap 2 MiB, depth bound consistent with the known format, duplicate-member detection and stream cancellation before unbounded allocation. Do not raise/remove the existing 4 KiB reader or its nested-object prohibition for create/rename.

Both methods verify getUser independently of proxy and use request-scoped session clients. PUT reuses the reviewed sameProjectOrigin comparison and JSON-only media type; no Host-built URL, forwarded-host trust, permissive CORS or GET mutation. Return private, no-store, max-age=0 and both CDN no-store headers on all handled successes/400/401/404/409/413/422/503, after the auth wrapper. Project-specific error mapping must not collapse DOCUMENT_TOO_LARGE/unsupported-format into a generic 503 through the existing small-error enum (`lib/projects/projectHttp.ts:94-130`).

Codes: 400 VALIDATION; 401 AUTH_REQUIRED; generic 404 PROJECT_NOT_FOUND; 409 REVISION_CONFLICT/REVISION_OVERFLOW; 413 DOCUMENT_TOO_LARGE; 422 DOCUMENT_INVALID/DOCUMENT_UNSUPPORTED; 503 BACKEND_FAILURE. Successful PUT is 200 with revision/time/changed. No raw DB/provider messages or caption content in errors/logs. GET unsupported content is an owned discriminated read-only result, not a foreign/missing inference. Browser adapter uses no-store/same-origin JSON and AbortSignal, returns typed outcomes and preserves uncertain-write details for the coordinator. On 401 halt autosave and preserve committed local work for explicit copy/re-authentication; do not automatically navigate away and lose it. A different account cannot resume the old project's queue; server ownership checks remain decisive.

## 6. Two-tab conflict and job-resume precedence

Recommend **conflict detection on save**, not periodic/focus full-document refetch in 5D. CAS is authoritative, avoids repeated 2 MiB reads and never overwrites a dirty editor on focus. A dashboard rename also increments the same revision, so it can legitimately conflict with a document save. No advisory-lock-only or client timestamp comparison replaces CAS.

On 409 stop automatic saves, retain local document/title/summary and show Conflict with **Reload latest**, **Copy my unsaved captions** and Stay. Copy offers clipboard UTF-8 SRT with download fallback, plus JSON download preserving the full committed document/title/summary. SRT intentionally cannot preserve all styles/settings; JSON can. No FM buffer, blob/path or media is included; local backup remains available even if the draft exceeds the SERVER save cap. Use user-triggered clipboard/download, safe filenames and revoke Blob URLs afterward. No external upload or persistent browser caption store.

Reload latest explicitly warns that local changes/history are discarded and offers copy first. After confirmation, a fresh owned GET/server reload replaces the baseline/revision and resets undo/redo/coalescing; do not keep undo entries that silently restore the discarded pre-conflict document. A simple full page reload is acceptable for 5D and clearly warns local media may need reattachment; source recovery UX improvements remain 5E. Cancelling keeps the original draft and conflict state. Never offer unconditional Force overwrite or auto-merge. Offline/401/backend failure while reloading leaves the local draft intact and reports a safe error.

Job rules:

1. Finish owned load and establish its canonical baseline before enabling job resume or edits. Keep the latest-job server route's existing ownership/status contract; no executor/result schema change.
2. A completed replay can auto-apply ONLY to a never-saved `{}`/NULL sentinel with no committed local edit, no pending composition/title/summary edit, no save in flight/conflict and no result already applied during this mount. The guarded decision must use a current ref/generation at RESULT ARRIVAL, not just the load-time cue count.
3. A persisted current/recognized document is authoritative even if its cues array is empty: a saved Remove All must not resurrect an old job. For any existing saved content/intent or concurrent local edit, retain the result separately and offer explicit **Replace with transcription** confirmation. Merge that safety with the existing manual-timing confirmation, not two contradictory dialogs. Do not silently mark a discarded job result as replacing project edits.
4. Confirmed replacement dispatches the existing loadTranscription command as one undoable committed change and enters the normal autosave queue. Undo before/after ACK follows the same generation/CAS rules. Replay/poll callbacks are aborted/ignored on project/account switch, explicit reload or disposal. Failure/status-only callbacks never overwrite document/title or mark the project Saved.
5. There is no persisted job-application receipt in this proposal. Once a result is saved as a normal format document, the sentinel exception no longer applies. If an intentional empty format-17 document exists, require confirmation even with zero cues. No extra column is needed solely to infer "empty means new".

## 7. Duplicate, destinations, Delete description and UI integration

### Duplicate contract

Add `duplicate_owned_project(p_project_id uuid, p_expected_revision integer, p_title text)` private definer/public invoker pair. The browser sends only source ID/revision/validated copy title, never a caption document, owner, source path, job or fingerprint. Use EXACTLY the existing create helper's owner advisory-lock key, then lock/filter the owned source, check expected revision and count ALL owned projects under that shared lock. At 100 return LIMIT_REACHED/409. No rate limiter, receipts or idempotency key; pending UI suppression remains the 5C rule and an independently repeated request may create another copy.

Copy the stored caption_document and its matching schema version, normalized copy title and ONLY the bounded source-summary fields. Preserve caption/word text, IDs within the copied document, styles/timing/provenance exactly; do not migrate/coerce the stored source while duplicating. `{}`/NULL may copy as empty; supported old formats may copy unchanged after route validation. Unknown/newer/invalid sources are rejected with safe unsupported/invalid outcomes, never replaced with empty. Enforce the same authoritative 2 MiB copy bound in the helper and route validation. Return the new summary, generated UUID/timestamps, revision 1, status draft and NULL source_fingerprint. The source row/revision/time does not change.

Do NOT copy jobs/results, media/handles/blob URLs, cleanup rows/claims, storage paths/reservations, aggregate usage, fingerprints, export artifacts or undo history. The copied metadata is only descriptive; the new project has no attached local video. No transcription/accounting side effect. Recommend title default is normalized source title truncated to **113 Unicode code points** plus ` (copy)` (7 code points), duplicate titles allowed. Re-copying appends the suffix again within the same 120 limit; no unbounded "find unique name" loop or numbering race. Owner may choose a different suffix before implementation.

Dashboard adds Duplicate beside Rename, with a confirmation/title dialog saying it copies saved captions/settings/source summary, not local video or unsaved edits. Success refetches the first page and exposes a native Open link; do not unexpectedly navigate a user away. Existing Delete stays disabled; useId supplies its explanation ID and aria-describedby, with text unchanged.

### Login and existing honest copy

Recommend change all three default sign-in/sanitizer defaults to **/projects**, while retaining every current next safety rule and explicit safe /editor?project=... intent. Also recommend recovery/invite PASSWORD_FLOW_DESTINATION **/projects** and success copy **Continue to projects**; no change to OTP consumption, Origin, session verification, email templates or sign-out destination. Authenticated /login redirects via the same sanitizer automatically. Do not rewrite explicit editor targets used by helpers/tests merely to make new defaults pass.

Update dashboard/create "fresh editor/not saved yet" copy only when owned load/autosave integration actually ships. A Saved indicator is for an acknowledged owned project snapshot, not a whole video/project-media upload. No-ID editor still clearly local. TopBar warning changes from hasCaptions to an explicit required persistence/leave-guard contract: saved projects leave without that false warning; dirty/saving/conflicting/invalid/pending input flush or warn. Empty-but-dirty documents are guarded; nonempty-but-saved documents are not falsely warned. Status and copy/Retry/Reload controls must work by keyboard, keep focus, use token surfaces in light/dark/System and respect reduced motion.

Reuse existing typography/spacing/radius tokens (`lib/design/tokens.css:6-41`), light/dark surfaces and semantic state colors (`:55-124`), reduced-motion/focus rules (`:134-150`) and button sizes/focus/state styling (`components/ui/styles.css:2-79`). Existing ModalDialog restores opener focus, handles native cancel and focuses an initial control (`components/ui/ModalDialog.tsx:36-82`); extend its established use for conflict/leave/Duplicate rather than inventing a second dialog system. Scope any additional save-state layout to the editor/dashboard; do not change shared tokens or existing project-title link styling.

## 8. Migration, ACL and compatibility delta

Propose ONE new CLI-timestamped migration later, NOT authored/generated/applied in this audit. No new columns/tables/indexes, storage buckets, quotas, rate limits, cleanup/executor functions or FK changes are recommended. Schema additions are additive functions only; permission normalization on those new signatures is security tightening. Existing project RLS, direct authenticated INSERT/UPDATE/DELETE denial, create/rename cap/revision behavior, auth triggers and service-role ACLs remain.

Create save and Duplicate helper/wrapper pairs with qualified references/empty search_path and independent helper auth.uid ownership. Revoke PUBLIC/anon/authenticated EXECUTE on each specific new full signature before granting authenticated on EXACTLY those four signatures plus needed private schema USAGE. Invoker wrappers require authenticated helper EXECUTE, as explicitly corrected in 5C (`M5C:114-124`). No ALL FUNCTIONS grant/default privilege change/private-table grant/service_role UPDATE. No exposed-schema addition. New read-only verification must report the merged expected **eight** authenticated-callable signatures (existing create/rename pairs plus save/Duplicate pairs), no others in project_private, and no PUBLIC/anon EXECUTE on them.

Compatibility: 5C's preflight/verification deliberately rejects other authenticated-callable private functions (`M5C:35-50`; `supabase/verification/phase5_stage_c_readonly.sql:3-22`), and its static test expects exactly its original four grants (`lib/security/phase5ProjectMutationsMigration.test.ts:89-106`). Preserve those historical files/tests and use a NEW 5D final-state verification/contract test. After 5D, rerunning 5C's old preflight/verification alone will flag the authorized additions; document this supersession instead of weakening original evidence. Count-only drift/title/document compatibility reports may inform owner remediation, but never rewrite legacy documents or expose row text. Tenant-isolation fixture compatibility and actual ACL parity remain separately authorized 5G work (`Test/evidence/phase5_stageC.md:260-263`).

## 9. Proposed Part 2 allowlists and split

These are future proposed paths, not permissions used now. No migration filename is invented today; a later brief must authorize the single local CLI filename-generation command if desired. Any path discovered beyond the approved implementation subset requires a revised brief, not an opportunistic edit.

### 2A - contracts, DAL, transport, pure coordinator and offline tests

- NEW `lib/projects/projectDocument.ts` / `.test.ts`: bounded unknown-JSON decoding, explicit format/sentinel handling, persisted projection/source summary, Unicode/size policy and read/write DTOs; reuse document model/migration/validator without changing them.
- NEW `lib/projects/projectPersistenceServer.ts` / `.test.ts`: session-owned full load, save/Duplicate RPC adapters and exact safe outcomes.
- NEW `lib/projects/projectDocumentHttp.ts` / `.test.ts`: larger streaming nested-JSON reader, duplicate/depth bounds, error/cache adapter reusing existing Origin/auth helpers. Keep small projectHttp/projectState APIs intact.
- NEW `app/api/projects/[projectId]/document/route.ts` / `route.test.ts` (GET/PUT), and `app/api/projects/[projectId]/duplicate/route.ts` / `route.test.ts` (POST).
- NEW `lib/projects/projectPersistenceClient.ts` / `.test.ts`: bounded snapshot fetch/save/Duplicate transport, AbortSignal and uncertain-write/401 outcomes; existing projectClient stays compatible.
- NEW `lib/projects/projectSaveCoordinator.ts` / `.test.ts`: pure generation/debounce/single-flight/retry/reconciliation/conflict state machine; injectable timers/network/clock, no React/global account cache or local draft store.
- NEW `supabase/migrations/<CLI timestamp>_phase5_stage_d_project_persistence.sql`, `supabase/verification/phase5_stage_d_readonly.sql`, `lib/security/phase5ProjectPersistenceMigration.test.ts`: new exact signatures, CAS/copy/cap/size contracts and SELECT-only final-state verification; authoring does not authorize application/querying.
- EXTEND only `tests/phase5-route-protection.test.ts` and `lib/security/clientServerBoundary.test.ts` for the new guarded routes/server-only graph; preserve earlier ownership/migration tests. APPEND `Test/evidence/phase5_stageD.md` with actual scope/checks/limitations.

### 2B - editor bridge, indicators/conflicts, Duplicate, destination cutover and mocked specs

- EDIT `app/editor/page.tsx`; NEW `components/editor/useProjectPersistence.ts` / `.test.tsx`, `ProjectSaveStatus.tsx` / `.test.tsx`, `ProjectConflictDialog.tsx` / `.test.tsx`, `ProjectDocumentUnavailable.tsx` / `.test.tsx`; EDIT `components/editor/EditorClient.tsx` and NEW `components/editor/EditorClient.persistence.test.tsx` for loaded initialization, commit/interaction gating, explicit source/title behavior and job-result precedence.
- EDIT `components/editor/TopBar.tsx` / `.test.tsx`, `components/auth/AccountMenu.tsx` / `.test.tsx`, `components/auth/SignOutButton.tsx` / `.test.tsx` for controlled leave/flush/cancellation integration; preserve the sign-out server action semantics. EDIT `components/editor/LegacyCaptionInput.tsx` / `.test.tsx` only for pending/Unicode-commit handshake, not mappings/conversion policy. Existing VideoStage, caption reducer/commands/document model, timing controls, renderer/exporter and transcription executor/routes need no planned behavior change.
- EDIT `components/projects/ProjectCard.tsx` / `.test.tsx`, `ProjectDialogs.tsx` / `.test.tsx`, `ProjectsDashboard.tsx` / `.test.tsx` for Duplicate, truthful save/load copy and Delete aria-describedby; APPEND dashboard/editor-save scoped `app/styles.css`. Do not undo the title underline polish or change token/font/shared-style values.
- EDIT `lib/auth/redirectTarget.ts` / `.test.ts`, `app/auth/actions.ts` / `.test.ts`, `components/auth/LoginForm.tsx` / `.test.tsx`, `lib/auth/passwordState.ts` / `.test.ts`, `components/auth/SetPasswordForm.test.tsx`, `app/auth/passwordActions.test.ts` and `lib/auth/passwordServer.test.ts` only for approved default/fixed destination/copy expectations. Production recovery components/actions should inherit the constant; no new flow/session/OTP logic is planned. `app/login/page.tsx` should need no change because it uses the sanitizer already.
- EDIT `tests/phase5-route-protection.test.ts` for the new editor load integration and `tests/projects-pages.test.ts`, `tests/projects.spec.ts`, `tests/login-shell.spec.ts`, `tests/auth-recovery.spec.ts` only for affected load/Duplicate/default/copy assertions. Keep explicit editor helper destinations; no live suite edits.
- NEW `tests/project-persistence.spec.ts`, `tests/project-persistence-visual.spec.ts`, `tests/support/project-persistence-fixtures.ts`; EXTEND `tests/support/supabase-auth-stub.mjs` only with isolated document GET/PUT-facing REST/RPC/save/Duplicate fixtures and deterministic revisions/failures, preserving earlier Auth/project behavior. Do not import fixtures into application modules or edit authStubBoundary.
- Minimal `playwright.config.ts` ignore / `playwright.production.config.ts` match additions and `package.json` new `test:visual:persistence`; no timeout/project/threshold/existing-script change. Existing `tests/projects-visual.spec.ts` and `tests/auth-recovery-visual.spec.ts` may update only intentional copy/state setup, not names/options/thresholds. EDIT `supabase/README.md`; APPEND `Test/evidence/phase5_stageD.md` with real results and gates.

No PNG is changed by this plan or automatically authorized by either proposed part. Later captures/updates need an explicit candidate/baseline allowlist. Live suites including auth-live/tenant-isolation must have their default/fixture compatibility changes handled in a separately authorized 5G task; do not broaden an offline part to edit/run them.

## 10. Test plan, visuals and 5G proof

Offline checks in future implementation parts: typecheck, lint, affected Vitest and full suite with RUN_ opt-ins removed, Vite envDir:false, maxWorkers:2, import/encoding/secret/stub guards, whitespace and exact allowlist checks. Latest recorded full baseline is 1,921 passed/54 skipped (`Test/evidence/phase5_stageC.md:292-296`); this audit did not rerun it. Report every added/deleted/skipped delta. SQL-text contracts are not SQL execution.

Vitest matrix:

- Auth-before-load and direct-handler bypass; A/B/malformed/missing non-enumeration; backend error distinct from empty; no admin/shared cache; minimal private DTOs. Empty sentinel, format 17, each supported legacy version, mismatched/null/newer/invalid format and oversized rows; no write during hydration/readonly fallback.
- Runtime decoder rejects wrong types/depth/duplicate keys, invalid IDs/non-finite numbers/unsafe Unicode; preserves Sinhala/English/emoji/combining text, style/provenance and intentionally empty documents. Never persist preview/render/FM buffers; reuse existing canonical Unicode fixtures. Preserve committed text with export warnings rather than truncating it.
- Generation/ACK ordering, 800ms coalescing, no preview/frame writes, long pointer hold beyond debounce, pointer cancel, selection/zoom filtering, title/summary edits, undo/redo across ACK, one in-flight/one newest pending, bounded retries, offline/manual Retry, uncertain save readback, mismatch conflict, disposal/account switch and late response fencing. Measure serialization frequency with injected counters and representative near-cap data; no frame-by-frame JSON serialization.
- Save text contracts: exact owner/CAS order, no-op/version/time, overflow, size/schema/metadata guards, qualified definer helpers/invoker wrappers and exact merged ACL set; source fingerprint/status/jobs untouched. Duplicate title Unicode limit, source revision, shared create cap lock, legacy sentinel/copy bound, metadata whitelist, fresh revision and no job/media/accounting copying. Live races cannot be proven by fake DAL tests.
- Component/SSR load initialization, Saved/Saving/Unsaved/Offline/failure/Conflict distinctions, linked errors, Copy/Reload confirmation/focus, pending legacy composition guard, Projects/brand/sign-out Stay/Escape/flush behavior, Delete description IDs, Duplicate confirmation and title retention, unchanged safe-next rules and new defaults.

Mocked Playwright: two browser tabs load revision r; A edits/saves r+1; B's save returns 409 and retains its draft; copying exports its own Unicode, Reload latest requires confirmation then shows A's data and resets history. Simulate offline and transient failures, recovery/Retry, ACK lost after commit, local edit during flight, larger payload rejection, 401 without draft loss, and account switch. Open existing/empty/newer projects; assert readonly unsupported mode never PUTs. Exercise saved-empty job replay, concurrent edit/result arrival and explicit replacement confirmation. Test create-to-editor load, stored-title editing, Duplicate opens an independent revision-1 project without jobs/media, cap error, default login/recovery destinations and explicit editor next. Use local fixtures for server-originated Supabase calls; browser page.route alone does not intercept the server DAL.

Propose **at most 24 NEW visual names**, six states x light/dark x 1440x900 desktop/390x844 mobile, all future/uncreated/PENDING owner approval:

- `persistence-saved-light-desktop.png`, `persistence-saved-dark-desktop.png`, `persistence-saved-light-mobile.png`, `persistence-saved-dark-mobile.png`.
- `persistence-saving-light-desktop.png`, `persistence-saving-dark-desktop.png`, `persistence-saving-light-mobile.png`, `persistence-saving-dark-mobile.png`.
- `persistence-offline-light-desktop.png`, `persistence-offline-dark-desktop.png`, `persistence-offline-light-mobile.png`, `persistence-offline-dark-mobile.png`.
- `persistence-failed-light-desktop.png`, `persistence-failed-dark-desktop.png`, `persistence-failed-light-mobile.png`, `persistence-failed-dark-mobile.png`.
- `persistence-conflict-light-desktop.png`, `persistence-conflict-dark-desktop.png`, `persistence-conflict-light-mobile.png`, `persistence-conflict-dark-mobile.png`.
- `projects-duplicate-light-desktop.png`, `projects-duplicate-dark-desktop.png`, `projects-duplicate-light-mobile.png`, `projects-duplicate-dark-mobile.png`.

The standard production-csp-win32 suffix is added by the current runner. Unsaved, unsupported-format and leave dialogs have functional/component assertions without adding more baseline names. Freeze network states/fixture clocks; await fonts/theme, move mouse (0,0), blur and reset scroll immediately before capture, preserving current comparison options (`tests/projects-visual.spec.ts:56-65`). Existing production visual conventions use desktop/mobile themes and a 0.002 pixel ratio (`tests/visual-shell.spec.ts:8-13,77-85`); match/ignore/script placement is explicit (`playwright.config.ts:4-16`; `playwright.production.config.ts:4-23`; `package.json:9-21`). No baseline generation/update follows from spec authorship.

Potential EXISTING affected images: all 20 dashboard candidates when notices/create copy/Duplicate change; eight editor-empty/editor-loaded full-page theme/viewport images and two top-bar theme captures for save-state UI; four recovery-success images when Continue copy changes. Enumerate actual differences later, do not mask the indicator/buttons or weaken thresholds. Current saved underline styling and all old snapshots remain untouched here. Owner approval is distinct from repeatability.

5G/owner live proof still required: applied-schema/function-owner/search_path/grant/exposure parity; A/B/anon direct REST/RPC save/copy negatives; strict stale/no-op/overflow; actual simultaneous saves and dashboard rename vs save; create/Duplicate 99-to-100 race under the shared lock; rollback and ACK-loss reconciliation; near-cap UTF-8/JSONB byte behavior and hosting request-size/time limits; session expiry/account switching; hosted Origin/cache headers including error paths; real browser offline/retry/navigation/tab-close limitations and text-input composition; actual job replay versus saved edits. No offline test proves deployed RLS, transaction locking, source identity, durable unload flush, owner visual acceptance or production readiness. Earlier executor/cleanup/retention gates remain (`Test/evidence/phase5_stageA.md:194-195`). No new source/export bucket, quota or rate policy is inferred.

## 11. Ranked risks, open questions and implementation size

### HIGH

1. **Lost edits through failed/ambiguous/stale saves or navigation.** Wrong-generation ACKs, blind retries, adopting another tab's revision, sign-out/client navigation and tab/process loss can discard unsaved work. Retain snapshots, reconcile unknown outcomes, halt on conflict/401, provide local copy, and guard controlled exits; never promise unload durability (`lib/captions/commands.ts:111-124`; `TopBar.tsx:121-154`; `SignOutButton.tsx:17-26`).
2. **Job replay overwrites intent, especially saved empty documents.** Current cue-count/manual-timing protections do not encode saved-empty versus never-saved state. Gate on load/sentinel/generation and explicit replacement, not cue count alone (`components/editor/EditorClient.tsx:766-821`).
3. **Malformed/newer data is silently coerced or reaches rendering.** A typed validator/migration helper is not an unknown-JSON decoder, and direct authenticated RPC bypasses Next semantics. Decode/version-check both load and write, return readonly error and preserve source (`lib/captions/document.ts:380-422,787-893`; `M5C:114-124`).
4. **Legacy-encoded renderer/composition text reaches persisted captions.** Raw FM ASCII is still syntactically Unicode and cannot be identified by a Sinhala-only regex. Persist only canonical reducer commits, keep composition/render caches transient, test Unicode document/history/SRT round trips and pending-input exit handling (`LegacyCaptionInput.tsx:45-94`; `lib/legacyFonts/rendering.ts:51-71`; `lib/legacyFonts/input.test.ts:78-94`).
5. **Authorization or CAS mistakes in new definer functions leak/overwrite foreign projects.** Session page access is insufficient; every helper independently verifies auth.uid/owner, and direct grants stay revoked. Exact helper EXECUTE is necessary but broad schema grants are not (`M5C:73-124`; `lib/projects/projectAccessServer.ts:9-38`).

### MEDIUM

- Serializing/comparing near-2 MiB documents on every render/slider move causes jank, memory pressure and excessive writes; queue references, debounce after interaction and serialize once per drain. The editor already retains up to 200 history states, so do not clone/serialize history (`lib/captions/commands.ts:46,423-430`; `StyleInspector.tsx:296-322`). Profile before claiming performance; a worker would require a later allowlist amendment.
- SQL/transport byte representations, legacy format support and source-duration validation can reject near-boundary or older content; preserve a local backup and fail visibly, never migrate/trim during an unrelated load (`M5A:111-152`; `lib/captions/document.ts:380-422`).
- Global title/source changes race dashboard rename; source reattachment can overwrite title or create misleading metadata/fingerprint associations. Use one revision, explicit title intent and no automatic source persistence/identity claims (`M5C:79-96`; `EditorClient.tsx:447-486`).
- Pre-5D ACL verification expects four callable signatures and will flag authorized new functions. Use a merged 5D verification asset and document historical compatibility; do not edit old migrations/tests (`M5C:35-50`; `lib/security/phase5ProjectMutationsMigration.test.ts:89-106`).

### LOW

- Copy suffix may truncate a grapheme at a code-point boundary, titles may repeat, and SRT copy omits styles; show the proposed copy title and offer full JSON as well (`lib/projects/projectState.ts:12-22`; `lib/captions/srt.ts:341-346`).
- Dense mobile header status/menus and live-region chatter can harm keyboard/mobile use; scoped token UI and state-transition announcements need review. Delete description IDs must remain unique (`components/projects/ProjectCard.tsx:48-58`; `components/editor/TopBar.tsx:121-154`).

### Open owner questions - recommended answers

1. **Debounce/retry/flush:** 800ms after committed edit/interaction end, at most two retries after 1s/3s, 5-second controlled-exit flush deadline; failure stays visible with copy/Stay. Accept?
2. **Size cap:** 2 MiB document plus 16 KiB HTTP envelope, SQL canonical JSONB-text authoritative cap, 4 KiB summary; no global table CHECK initially and no truncation. Accept the near-boundary representation caveat?
3. **Conflict timing:** CAS on save only; no periodic/focus refetch or auto-merge. Explicit Reload latest discards history only after confirmation/copy. Accept?
4. **Title editing:** enable persistence of the existing editor title field in the SAME atomic save as captions/summary; no filename-based auto-rename or separate editor rename request. Accept?
5. **Login/recovery/invite:** /projects for all default/fixed completion destinations, Continue to projects copy, explicit safe editor next preserved and sign-out still /login. Accept?
6. **Duplicate title/copy:** truncate normalized source to 113 code points plus ` (copy)`, allow duplicate names/repeated suffixes; copy stored captions/schema/bounded summary only, revision 1, draft/NULL fingerprint, shared 100 cap and no receipts/rate limiter. Accept?
7. **Format policy:** exact empty sentinel is clean; current 17 loads; known 1-16 decode/migrate in memory then upgrade only on user save; unknown/newer/malformed content gets a non-editable panel. Accept?
8. **View state/no-ID editor:** persist selectedCueId=NULL/timelineZoom=1 and ignore view-only edits; retain explicit /editor as local-only with no implicit project creation. Accept?
9. **Resume:** auto-apply only a never-saved untouched sentinel; persisted empty documents and any local edit require Replace with transcription confirmation. Accept?
10. **Input/exit safety:** include the minimal legacy pending/Unicode-commit handshake and Projects/brand/sign-out guard callbacks, preserving mapping and sign-out server semantics. Accept the broader integration paths necessary to prevent local-data loss?
11. **Validation trust boundary:** full semantic TypeScript decoder/validator plus SQL owner/CAS/shape/size checks, with defensive load on direct-RPC data; no claim of full SQL semantic parity. Accept, or require a separately designed server-only write model?
12. **Metadata/fingerprint:** bounded descriptive metadata only, no automatic recovery rewrite/fingerprint persistence or identity claim; reconcile source identity in 5E. Accept?

Recommend **2A before 2B**, with separate review/commits and no migration application implicit in authoring. Rough 2A size: 20-23 files, 1,200-2,000 production/SQL lines plus 900-1,500 test lines, about 3-5 focused engineering days. Rough 2B: 35-45 files (including affected auth/component/spec tests), 1,400-2,200 integration/UI lines plus 1,000-1,800 test/spec lines, about 4-6 focused days plus owner browser/visual review. These are planning estimates; runtime decoding across legacy formats, pending input and lifecycle fencing dominate uncertainty. If a part is too large, split 2A into contracts/transport and coordinator/offline tests under a revised brief rather than mixing renderer/5E/cleanup work into 5D.

## 12. Part 1 checks and NOT RUN

git diff --check and staged whitespace check PASS; only Test/evidence/phase5_stageD.md is added. No source, test, migration, verification, snapshot, config, README or earlier evidence file is changed. No implementation, migration generation or tests ran in this docs-only audit.

NOT RUN: typecheck/lint/Vitest, builds, servers/stubs, browsers/Playwright (including listing), Supabase CLI, SQL/catalog queries, live tests, Dashboard inspection, email, Storage operations, migration application, deployment and push. No .env.local or Test/.env was opened or printed. All hosted assertions above are owner-supplied, all proposed behavior remains unimplemented, and prior 5A/5B/5C closures are not reopened by this plan.

## Part 2A - document contracts, owned server load, routes, transport and save migration

Baseline: `cf6a274`. This part authors the data/HTTP contract only. No editor/page/component, coordinator, autosave UI, job-resume integration, auth destination, renderer/exporter/model, legacy-font implementation, Duplicate, README, browser spec/config or PNG is changed. Earlier Part 1 proposals remain historical where the owner's Part 2A decisions supersede them.

### Owner decisions and amendments

- Only exact `{}` with NULL schema is the clean empty sentinel. Only format/schema 17 is decoded; every older/newer/unknown/mismatched/malformed/oversized document is an owned read-only result with a reason and NO document body. There is no legacy document decoder/migration or raw download path. Supported owned GETs may return their caption document: the owner explicitly clarified that the no-caption-content restriction applies to errors and logs.
- Persistence projection changes only selectedCueId to null and timelineZoom to 1; all other fields and canonical text remain unchanged. Equality ignores JSON object-key order. No normalization or legacy conversion is introduced. Optional undefined object members produced by reducer resets have the same omitted-member semantics as JSON serialization; required fields and undefined array entries remain rejected.
- The existing 2 MiB UTF-8 document, 16 KiB envelope, 4 KiB metadata, shared 120-code-point title rules and format-17 semantic validator are used. SQL applies its own canonical JSONB-text bound; near-boundary JSON/JSONB byte representations can differ. No table-wide size CHECK, new quota/rate/receipt, column/table/index/bucket/cascade or direct write grant is added.
- The one authorized filename command, `npx supabase migration new phase5_stage_d_project_save`, created `20261028002144_phase5_stage_d_project_save.sql` and also touched tracked `supabase/.temp/cli-latest`. Work stopped; the owner then authorized `git restore supabase/.temp/cli-latest`. That file was restored and git status confirmed no other change under `supabase/.temp`. No further Supabase CLI command ran. The migration has NOT been applied or executed by this agent.
- The owner reported a local PostgreSQL parse failure in the draft's inline CASE inside IF. The metadata limit is now computed into declared `max_value numeric` before the condition. A SQL-text regression guard rejects CASE inside IF/ELSIF/WHILE conditions; it does not establish PostgreSQL syntax/runtime correctness.
- Both GET/PUT use the shared guardedDocument adapter, which composes the existing projectHandler/withVerifiedUser. Duplicate route try/catches and unused documentHeaders were removed. Existing auth verification and post-wrapper private/CDN no-store headers remain authoritative, including 401 and unexpected thrown failures.

### Real document shape evidence and drift guards

`lib/captions/document.ts:37-59` defines CaptionCue with required `words: TimedWord[]` at line 42. `fromTranscriptionResult` initializes words and returns timed/approximate arrays (`:650-669`), the SRT producer delegates to it (`lib/captions/srt.ts:317-331`), and load/import commands clone the cue arrays (`lib/captions/commands.ts:824-845`). Therefore neither the TypeScript words check nor SQL's coarse cue.words-array check needs relaxing.

CaptionGlobalStyle combines required RenderStyle base fields with required caption-specific fields (`lib/captions/document.ts:123-148`; base fields `lib/renderer/canvasRenderer.ts:89-98`). DEFAULT_GLOBAL_STYLE supplies the complete key set (`lib/captions/document.ts:234-281`), and createProjectDocument supplies that full default (`:534-553`). The decoder's STYLE_KEYS exactly match the factory's globalStyle keys. Per-cue style overrides are partial and remain optional; reset commands can explicitly leave undefined optional overrides (`lib/captions/commands.ts:1458-1468`), which are accepted as absent when serialized, without relaxing required global fields.

Producer tests invoke the actual factory, every document-changing command in the current CaptionCommand union, transcription and SRT producers, the existing canonical Sinhala/joiner/mixed-English/emoji SRT fixtures, the existing legacy-SRT producer's already-converted Unicode/provenance, and intentional Remove All. Every output passes decodeDocument, JSON round trip, persistence projection and a mirror of SQL's coarse root/container/words expectations. A command-union inventory guard catches missed future command variants; key guards compare factory root keys to decoder DOCUMENT_KEYS and the SQL document_keys array, and globalStyle keys to STYLE_KEYS. These are offline compatibility/text expectations, NOT execution of SQL. No conversion logic was added to persistence modules.

### Security and transport contract

- One cookie/session-client owned load selects only the approved eight columns with both id and verified owner predicates. It never joins jobs, uses an admin client or shared cache, or equates an outage with an empty document. Unsupported/invalid content does not escape in a response body.
- PUT orders verified auth, reviewed sameProjectOrigin/JSON content type, UUID, bounded streaming read, nested JSON duplicate/depth/Unicode/number checks, format-17 structural/semantic validation, projection/size check and RPC. Missing/foreign/malformed IDs share the generic 404. The existing 4 KiB small-body reader is untouched.
- Errors retain the separate document enum and safe codes, never provider diagnostics or caption content. All handled statuses carry private/no-store/max-age=0 plus both CDN no-store headers after auth wrapping. Tests exercise direct handler invocation without proxy, A/B/missing/malformed negatives, each status and thrown failures.
- Browser transport uses same-origin credentials, no-store, AbortSignal and no automatic retries. A dispatched write with lost/unreadable/aborted response is UNCERTAIN, retaining expected revision and the exact generation reference for the later coordinator. Offline/pre-abort before dispatch is distinct; 401 stops as signed-out.
- The save helper independently checks uid, locks an owned row, denies missing/foreign before revision details, always conflicts on stale revision, validates coarse current-document/metadata/title/byte shape, returns unchanged revision/time on exact matching-revision no-op, and rejects changed max-int revisions. UPDATE touches only document/schema/title/metadata/version. Two exact helper/wrapper EXECUTE grants extend the prior four-function set to SIX; PUBLIC/anon are revoked first and existing table/RLS/service-role permissions remain unchanged.

### Offline verification and count delta

- `npm run typecheck` and `npm run lint`: PASS. `git diff --check` and staged whitespace checks: PASS. Exact allowlist/protected-path comparison confirms only the 16 Part 2A paths changed and the original Part 1 text is preserved. No existing migration, 5C verification/test, PNG, component/editor/model/auth/transcription file or config changed; `supabase/.temp` has no remaining changes.
- Targeted Vitest: 8 files / 259 passed initially. After the additional command-union guard, the final full run contains **260 passing tests in those eight affected files**: projectDocument 119, projectPersistenceServer 31, projectDocumentHttp 31, projectPersistenceClient 20, document route 21, phase5ProjectSaveMigration 10, phase5-route-protection 18 and clientServerBoundary 10. The six new files contribute 232 cases; existing boundary tests add 3 and route-protection adds 2. **Total new cases: 237; deleted: 0; added skips: 0.** Existing test cases were preserved; the route-inventory assertion changes 12 to 13 for the new GET/PUT route.
- Full Vitest: **161 files passed / 6 skipped (167); 2,158 passed / 54 skipped, 0 failures; 2,213 reported total; 56.36 seconds.** Delta from 1,921 passed / 54 skipped is **+237 passed / zero skip delta**. Reported total is transcribed as emitted by Vitest, not adjusted to fit arithmetic. Import/client-server boundary, encoding, secret and Auth-stub boundary guards were included with all new files staged.
- Test invocation uses the installed Vitest Node API with run:true, watch:false, maxWorkers:2 and Vite envDir:false, deleting every RUN_ opt-in by name from the child process without printing any environment value. Guarded live/paid suites stayed skipped; no real env file was loaded by the test runner.
- Final staged encoding/secret/Auth-stub guard rerun after the evidence update: 3 files / 4 passed / zero failures or skips. Those three guards and their allowlists are untouched; only the explicitly authorized client/server boundary guard was extended.
- Initial new-test failures were fixture/assertion issues: unsupported italic preset configuration was rejected by the real producer, auto-split required exactly the producer's proposed piece count, and a forbidden-statement regex initially matched TRUNCATE inside a privilege string. Fixtures now use accepted configuration/real split-command generation, and the SQL assertion excludes quoted literals. No production guard, existing test or validator was weakened.
- Commit split: the first commit contains source, route, browser transport and their tests plus the two existing test extensions (12 files, including projectPersistenceServer.ts/projectPersistenceClient.ts and their tests). The second contains exactly this evidence file, the new save migration, the new read-only verification and phase5ProjectSaveMigration.test.ts (4 files). No live/database/browser result is inferred from mocks or SQL text assertions.

### Remaining gates and NOT RUN

Migration not applied. Direct authenticated RPC callers can bypass Next semantic validation: SQL intentionally checks coarse shape/ownership/CAS/size only, and owned load defensively decodes before returning editable content. Actual SQL syntax/runtime and return shape, effective grants/catalog/exposed-schema parity, concurrent saves/no-op/overflow, canonical byte-boundary behavior, hosted request-size/time limits, real Origin/cache/session behavior and tenant-isolation fixture compatibility remain Stage 5G/owner checks. The new SELECT-only verification includes a merged six-function matrix and ONE query returning all checks as a single jsonb result; PostgreSQL has no column-level DELETE privilege, so DELETE is checked at table level and INSERT/UPDATE at both levels. Historical 5C migration/test/verification are untouched; its four-function final-state inventory is superseded after 5D.

NOT RUN: server/stub, browser/Playwright (including discovery/listing), build/start, SQL/PostgreSQL/catalog query, migration application/db push, Supabase CLI beyond the one filename command, live tests, Gemini, email, Storage, deployment or push. No real env file was opened/read/printed. Existing guarded live suites remain opted out; no PNG or snapshot operation occurred.

## Part 2B-1 - owned load and autosave core

Baseline: 545b46e; full offline reference 2,167 passed / 54 skipped. The owner reports the Part 2A save migration applied; this agent did not query or apply it. All Part 2A modules/tests, migrations and verification assets remain untouched. Earlier Part 1 coordinator/reconciliation/UI proposals are superseded by the owner's Part 2B-1 decisions where they differ.

Owned editor pages now authenticate before the one owned load, map only PROJECT_NOT_FOUND to the generic missing/foreign/malformed/array denial, preserve backend errors for the safe boundary, and mount no editor for unsupported/invalid data. Current/sentinel data initialize a clean history at the loaded row revision, with no hydration write. Page keys include verified account/project identity. The no-project editor keeps prototype/local behavior, its caption-based leave warning and no indicator.

The pure coordinator uses cheap root-reference/title checks between 800ms debounce expiries, one frozen in-flight JSON snapshot and one newest pending generation. Selection/zoom normalize through the unchanged Part 2A projection. Timers/network are injectable; it never reads wall-clock time. Capture/equality work happens at an eligible debounce/explicit lifecycle flush, or the required conflict GET comparison, never per render/keystroke/drag frame. Pointer capture/end/cancel/lost-capture only defers persistence capture; reducer/history/timing/renderer behavior is unchanged.

Retries preserve the exact input object, generation and expected revision, with at most two automatic retries after 1s/3s; offline pauses and online resumes. A 503/network loss is never proof of rollback. On 409, equal owned GET data adopts the server revision for the in-flight generation; different data halts in Conflict and retains the local draft. 401 and permanent failures halt automatic requests. Late callbacks from disposed identities are fenced. Strict Mode effect replay is handled by deferred, weak-keyed lifecycle counters, not a shared account/draft cache.

The TopBar slot reports all requested states with visible polite text, linked title errors, Retry focus and a persistent conflict banner. Reload latest confirms discarding local edits, removes the native unload guard for that approved reload and performs a full page reload. Owned Projects/logo leave warnings and beforeunload use the same unsaved-work condition; the local editor remains caption-based. The best-effort flush has no unload durability promise. No save-and-leave, sign-out cancellation, copy/download, replacement UI or legacy-input handshake is added.

The existing probe already supplies every bounded source field inside EditorClient. Only explicit attachment updates its descriptive summary; recovery/hydration never enqueue it or rename an owned project. No media/player/source-handle module was edited. Job replay can auto-apply only to an untouched loaded sentinel, checked through a current coordinator ref at result arrival; saved-empty/current documents and any edit keep their intent. There is no executor/route/result schema change.

The stale dashboard notice is removed; Create copy now states automatic caption saving. Disabled Delete has a per-card unique aria-describedby explanation, and title-link polish is unchanged. CSS is append-only and owned-editor scoped with existing tokens; the local layout remains unchanged. Stub additions precede and preserve all existing Auth/project handler text, adding isolated document/select/save modes and counters. Browser-originated failures use page.route. The new production-CSP visual script/spec proposes exactly 20 untracked/unstaged candidates; no existing comparison option/timeout/project/script changes.

Verification, per-file count deltas, browser results, candidate names and tracked image outcomes are recorded below after execution. Pending owner review is distinct from snapshot repeatability. Live Supabase/RLS/catalog/CAS races, host limits and byte-boundary behavior, tenant-isolation fixture compatibility and lifecycle durability remain Stage 5G; source identity is 5E, cleanup-safe Delete is 5F.

NOT RUN: live Supabase, SQL, Supabase CLI, email, deployment or push. No .env.local or Test/.env was opened/read/printed. Production-CSP runners retain their existing automatic env loading and local public Supabase URL/key overrides; no runner was hardened or changed.

### Executed verification and test inventory

Typecheck and lint PASS. Final targeted Vitest: 11 files / 104 passed (coordinator 25, hook 7, EditorClient integration 10, status 9, unavailable panel 4, TopBar 11, ProjectCard 4, ProjectDialogs 4, ProjectsDashboard 6, route protection 18, projects pages 6). Five new unit files contribute 55 cases; existing tests add eight cases (TopBar five, ProjectCard one, projects pages two). New: 63; deleted: zero; added skips: zero. Full Vitest: 167 files passed / six skipped (173); 2,230 passed / 54 skipped / zero failed, 2,285 reported total, 101.25s. Delta from 2,167 / 54: +63 passing and zero skip delta. Counts are copied as emitted, including the reported total. The env-safe installed Node API invocation removes all RUN_ keys, uses envDir:false, run:true, watch:false and maxWorkers:2. Import/client-server boundary, Auth-stub boundary, encoding and committed-secret guards are included with new files tracked in the index.

Mocked browser persistence spec: 10 passed (38.5s). Existing projects/editor-shell/login-shell/auth-recovery run: all 98 passed, with no failed tests in the final last-run artifact. Initial persistence attempts stopped at the first case (one failed / nine not run each): hidden dialog text contaminated the status region, then browser timers received the coordinator as their receiver. The dialog now sits outside the polite region; default timer wrappers call globals without that receiver, with an additional unit regression. No existing assertions were weakened.

New production-CSP visual run one: 20 expected missing-snapshot failures wrote exactly 20 candidates. Run two: 20 passed (50.5s), without any update flag. Existing visual-shell report-only run: 18 passed (30.3s), no tracked baseline failure. Candidates stay untracked/unstaged and PENDING owner visual review; repeatability is not approval. Clocks/network are frozen, fonts/theme awaited, mouse moved away, active element blurred and scroll reset; mobile cases also assert status/control non-overlap.

Candidate inventory (all under tests/project-persistence-visual.spec.ts-snapshots/):

- persistence-conflict-dark-desktop-production-csp-win32.png
- persistence-conflict-dark-mobile-production-csp-win32.png
- persistence-conflict-light-desktop-production-csp-win32.png
- persistence-conflict-light-mobile-production-csp-win32.png
- persistence-failed-dark-desktop-production-csp-win32.png
- persistence-failed-dark-mobile-production-csp-win32.png
- persistence-failed-light-desktop-production-csp-win32.png
- persistence-failed-light-mobile-production-csp-win32.png
- persistence-offline-dark-desktop-production-csp-win32.png
- persistence-offline-dark-mobile-production-csp-win32.png
- persistence-offline-light-desktop-production-csp-win32.png
- persistence-offline-light-mobile-production-csp-win32.png
- persistence-saved-dark-desktop-production-csp-win32.png
- persistence-saved-dark-mobile-production-csp-win32.png
- persistence-saved-light-desktop-production-csp-win32.png
- persistence-saved-light-mobile-production-csp-win32.png
- persistence-saving-dark-desktop-production-csp-win32.png
- persistence-saving-dark-mobile-production-csp-win32.png
- persistence-saving-light-desktop-production-csp-win32.png
- persistence-saving-light-mobile-production-csp-win32.png

Dashboard report-only result: 16 expected tracked failures / four passed (all rename states). Empty/populated/error layouts move upward after notice removal; Create changes the authorized sentence. Representative actual/diff images were inspected: changes match that copy/layout; no shared style/token changed. Exactly these failing dashboard images are eligible for the separate third commit, only after the first two commits and passing recovery comparison:

- projects-create-dark-desktop-production-csp-win32.png
- projects-create-dark-mobile-production-csp-win32.png
- projects-create-light-desktop-production-csp-win32.png
- projects-create-light-mobile-production-csp-win32.png
- projects-empty-dark-desktop-production-csp-win32.png
- projects-empty-dark-mobile-production-csp-win32.png
- projects-empty-light-desktop-production-csp-win32.png
- projects-empty-light-mobile-production-csp-win32.png
- projects-error-dark-desktop-production-csp-win32.png
- projects-error-dark-mobile-production-csp-win32.png
- projects-error-light-desktop-production-csp-win32.png
- projects-error-light-mobile-production-csp-win32.png
- projects-populated-dark-desktop-production-csp-win32.png
- projects-populated-dark-mobile-production-csp-win32.png
- projects-populated-light-desktop-production-csp-win32.png
- projects-populated-light-mobile-production-csp-win32.png

Recovery visual report-only run: 24 passed (27.2s). Thus the only tracked failures are the 16 dashboard images listed above; editor-shell/visual-shell and recovery images remain unchanged. The authorized third step will select only empty/populated/create/error dashboard cases (excluding all passing rename snapshots), update those 16 PNGs, rerun the full dashboard spec without the update flag, and commit PNGs separately. All new persistence candidates remain untracked/unstaged and owner review remains pending.

Final source-scope checks: exactly 32 approved paths; original CSS/evidence prefixes intact; pre-existing stub handler tail byte-for-byte unchanged; package.json adds only the new visual script; config changes add only visual match/ignore entries; no Part 2A, migration, verification, guard/allowlist or non-dashboard tracked image change. Whitespace checks PASS. The two source/spec commits preserve the requested split; the conditional third commit contains only the failing dashboard PNGs. All authorized browser invocations began with ports 3000/3100/54329 free and the runner shut down its servers afterward. Automated repository guards are rerun after staging this final evidence.

## Part 2B-2 - conflict recovery, controlled exits and typing guard

Baseline HEAD 3da9a56; the current env-safe full Vitest baseline was run before edits: 167 files passed / six skipped, 2,230 passed / 54 skipped, zero failures (2,285 reported total), 70.70s. The owner reports Parts 2A/2B-1 live-checked; this agent has not independently checked hosted data. The owner approved AccountMenu/sign-out-button additions after the initial scope stop: optional signOutAction forwarding and explicit cancelled resolution, preserving defaults and throw-to-error behavior. No env file was opened.

The coordinator clears external pointer holds, resets retained-flight retries on reconnect, guards server-title parsing during 409 reconciliation, and implements flushAndWait (default 8,000ms; saved/failed/conflict/signed-out/timeout). It ignores pointer holds only for controlled flushes, preserves composition holds, coalesces the newest pending snapshot behind one immutable request, fences late callbacks, and settles waiters on disposal/sign-out. Real sign-out aborts and permanently halts future writes before the unchanged action begins; an abort cannot undo a dispatched server write. No draft is put in storage.

Conflict recovery is a full-width row under TopBar; the short polite label remains Conflict. Copy uses ordered cue texts, Download uses the existing unmodified serializeCaptionCuesToUnicodeSrt and a sanitized title-unsaved.srt filename, and Reload latest keeps explicit discard confirmation/full reload. The draft is not changed or uploaded by recovery actions. Owned leave/sign-out dialogs add the approved three actions, stay on any unsaved result and fence navigation after Stay. Local-editor DOM/copy and clean-owned sign-out remain unchanged.

LegacyCaptionInput adds only a boundary callback and ref flag, with no added per-keystroke state/serialization. Existing FM parsing, Unicode commit, paste and validation behavior stays unchanged. Completed latest-job results that cannot auto-apply offer a dismissible notice once per job id, confirm replacement through the existing applyTranscriptionResult path and retain Undo; untouched sentinel auto-apply is unchanged. Existing manual-timing confirmation is preserved. No Part 2A, migration, verification asset, model/reducer/command/history, semantic validator, renderer/exporter/media module or transcription route/executor/schema was edited.

The existing stub handlers are untouched. The fixture helper adds only one synthetic completed job; the new mocked spec covers local copy/download, confirmed reload, successful and failed controlled leave, sign-out cancellation/halting, IME/FM capture holds, replacement/Undo and the local workspace. New spec already matches the default config, so neither config nor package.json needs editing. Visual updates are restricted to the four existing persistence-conflict images in the separate third commit; all other images are report-only.

### Offline verification and case delta

Final typecheck and lint PASS. Targeted Vitest: 10 files / 111 passed. Full Vitest: 169 files passed / six skipped (175), 2,269 passed / 54 skipped / zero failures (2,324 reported total), 103.88s. Delta from the measured 2,230 / 54 baseline: +39 passing, zero deleted tests and zero added/removed skips. The existing conflict reload/Stay/Escape assertions moved from the status component to the conflict-panel test; they were preserved. Counts are copied as emitted, including the reported total. Env-safe Node API invocations remove every RUN_ key, use envDir:false, run:true, watch:false and maxWorkers:2; no real env file is read by Vitest. New files were staged before the full import-boundary/Auth-stub/encoding/secret guard run.

Per-file totals: coordinator 37 (+12); hook 10 (+3); status nine (one new short-label case replaces the moved reload case); conflict panel three (one moved, two new); replacement notice two (+2); EditorClient integration 13 (+3); TopBar 23 (+12); LegacyCaptionInput eight (+2); AccountMenu three (+1); SignOutButton three (+1). New-case inventory:

- Coordinator: external pointer release; reconnect after exhausted retries; malformed reconciled server title; flush drains newest pending behind one flight; flush failed/conflict/signed-out (three cases); timeout without concurrent request; clean/invalid/offline/composing flush results; composition flag/capture budget; sign-out abort and late-ACK fencing; disposal settles waiters (12).
- Hook: window pointerup, pointercancel and blur release holds (three).
- Status: short Conflict label without recovery actions (one).
- Conflict panel: ordered plain-text copy; existing SRT download and safe filename (two new; original reload confirmation/focus case moved intact).
- Replacement notice: non-modal/confirm/cancel/focus; dismiss without replacement (two).
- EditorClient: completed-job offer/confirm/cancel/Undo/once-per-job; IME holds writes; dismissal persists through later edits (three).
- TopBar: Save and leave saved/failed/conflict/signed-out/timeout (five); sign-out Stay/anyway/save (three); failed save-and-sign-out cancels pending then permits anyway (one); local/clean-owned direct sign-out (two); Stay fences a late successful flush (one). Existing owned Leave assertions use the newly approved Leave anyway label; local Leave assertions remain unchanged.
- LegacyCaptionInput: native composition boundaries and unmount release; FM start/commit with unchanged Unicode output (two).
- AccountMenu: optional signOutAction forwarding (one). SignOutButton: cancelled resets pending without error and allows another attempt (one); the original thrown-error test remains passing.

The first targeted run was 107 passed / one failed because a newly written Sinhala expectation was encoded as question marks by the Windows pipe. The new literals now use explicit Unicode escapes; original fixtures and mappings are unchanged. Targeted rerun passed 111/111 after integration coverage was added. Initial lint identified a ref write during render and an effect dependency; callback-ref refresh now runs in an effect and the existing loaded-kind dependency is used explicitly. Final lint is clean; no guard/config/allowlist was weakened.

### Mocked browser results

New Part 2B-2 spec: nine passed (46.1s). First attempt: one passed / one failed / seven not run; the new Save-and-leave test incorrectly queried an Open-prefixed link name while the rendered dashboard correctly showed the saved title. Only that new locator was corrected.

Grouped existing persistence/projects/editor-shell/login-shell/auth-recovery run: 91 passed / one failed / 16 not run (4.4m). The first auth-recovery validation test navigated via a native empty GET to /forgot-password? and found no client error summary; its serial remainder was skipped. This is consistent with a pre-hydration click under the concurrent offline/browser load, not proof of a product regression. A separate unchanged auth-recovery invocation passed all 17 (14.5s). Thus all 108 existing cases have passing results across the grouped run and isolated recovery rerun. No existing spec, timeout or assertion was changed. All tracked editor comparisons in editor-shell passed.

### Visual verification

The single scoped update invocation used test:visual:persistence with --grep 'persistence conflict ' --update-snapshots --workers=1 --reporter=line: exactly four passed (24.9s), regenerating only the four existing conflict baselines. The full persistence visual spec then passed 20/20 (46.4s) without an update flag; all other persistence baselines matched. All four new captures were inspected: the full-width recovery row wraps on mobile, with a short Conflict label in the TopBar. Repeatable comparisons are not owner visual approval. Changed-image inventory:

- persistence-conflict-dark-desktop-production-csp-win32.png
- persistence-conflict-dark-mobile-production-csp-win32.png
- persistence-conflict-light-desktop-production-csp-win32.png
- persistence-conflict-light-mobile-production-csp-win32.png

Existing visual-shell report-only run: 18/18 passed (31.7s), with no update flag and no tracked editor/home/login image failures.

Projects report-only visuals: 20/20 passed (28.5s). Recovery report-only visuals: 24/24 passed (26.5s). Every report-only visual invocation ran exactly once, with no update flag. Failing tracked images in comparison runs: NONE. Only the four authorized persistence-conflict PNGs changed; there are no new candidates or untracked snapshots. The revised conflict appearance remains PENDING owner visual review.

### Final scope, commit split and remaining gates

Exact source/test/doc allowlist: 25 paths, plus exactly four authorized conflict PNGs. CSS and prior evidence prefixes are preserved. Part 2A, migrations, verification assets, package/config scripts/options, existing mocked specs, every stub handler, document model/reducer/commands/history, validators and renderer/exporter/media/transcription modules are untouched. No new dependencies. Typecheck, lint and working/index whitespace checks pass; the final staged import/client-server boundary, Auth-stub, encoding and secret checks are rerun after this final evidence update.

Commit one contains 21 source/unit paths including the approved AccountMenu/SignOutButton additions; commit two contains exactly the new mocked spec, fixture-helper extension, README and evidence; commit three contains only the four conflict PNGs. All browser invocations checked ports 3000/3100/54329 free before starting, and runner-owned servers shut down afterward. Final git/port checks are performed after commits. Existing runners retain their owner-authorized automatic env loading with local-stub public URL/key overrides; no runner or real env file was read or changed.

Offline/mock evidence cannot establish real Supabase/RLS/grants/CAS concurrency, hosted byte limits, real session invalidation, clipboard permission policy, mail delivery or lifecycle durability. Live/hosted proof remains Stage 5G. NOT RUN: live Supabase, SQL/PostgreSQL/catalog verification, Supabase CLI, email, deployment or push. No .env.local or Test/.env was opened/read/printed; no push.

## 2B-2 follow-up - failed sign-out recovery, retry wait and dialog spacing

Baseline HEAD c5374fe; approved offline reference 2,269 passed / 54 skipped. The owner reports Parts 2A/2B-1/2B-2 live-checked; no independent live claim is made here. AGENTS/CLAUDE and the installed Next client-component guide were read. Real env files were not opened. All prior evidence is preserved.

resumeAfterFailedSignOut only runs while signingOut and before disposal. It clears the sign-out halt, resets requesting, creates a fresh controller and reuses any exact retained input/revision. Save and reconciliation callbacks are fenced by controller identity as well as flight identity: a late response from the aborted attempt cannot acknowledge or reset the resumed request. Clean/dirty/offline/title-invalid state is restored, followed by the usual debounce. The hook exposes the method; TopBar calls it on both dialog and direct sign-out throws, preserving rejected-button or inline error handling. EditorClient adds only the optional prop pass-through. Existing observe(), typing flags, Part 2A contracts and document/media/transcription behavior are unchanged.

flushAndWait now waits through transient failed labels while automatic retries remain eligible. The terminal-halt paths explicitly notify waiters even if the visible failed label does not change. Only actual halted/exhausted, offline or invalid-title failure ends the wait early; success, Conflict, signed-out and timeout retain their meanings. Active composition returns composing with Finish typing, then try again. The exact immutable request/revision and single-flight/newest-pending rules remain unchanged.

Confirm action groups in TopBar, ProjectConflictPanel and ReplaceTranscriptionNotice use cd-dialog-actions. One appended editor-scoped rule wraps the buttons, aligns them and uses existing sp-3 for the 12px gap/top margin. leaveMessage precedes the row. Button size/order/handlers and focus order remain unchanged. Only sign-out body copy changes to Sign out anyway?; navigation copy stays Leave anyway?. ProjectSaveStatus has no Reload confirm in the current tree (it moved in 2B-2), so no dialog or wrapper was invented there and that file/test remain untouched.

Targeted logic run: three files / 86 passed. Final affected run: seven files / 115 passed (coordinator 47, hook 11, TopBar 30, conflict panel three, replacement notice two, status nine, EditorClient integration 13). Typecheck and lint PASS. Existing FM tests/behavior are untouched. New tests cover exact retained-flight/new-controller recovery, committed-write 409 adoption, late-response fencing, later saves, saved/unsaved/offline restoration, no-op/disposed resume, retry-wait success/exhaustion, unchanged cheap observe/typing flags, restored unload guard, throwing dialog/direct/inline sign-out paths, composing message, contextual copy and action rows. The old failed-flush assertion now advances both retry waits; composition expects its new distinct result. No tests deleted or skipped.

### Follow-up verification results and delta

Full env-safe Vitest: 169 files passed / six skipped (175); 2,287 passed / 54 skipped / zero failed, 2,342 reported total, 112.33s. Delta from 2,269 / 54: +18 passing, zero deleted and zero added/removed skips. No test file was added. Invocations strip every RUN_ key, use Vite envDir:false, run:true, watch:false and maxWorkers:2. Reported totals are copied without adjustment. All repository guards were included.

New case inventory: coordinator ten (new-controller exact-flight/late-ACK recovery; aborted committed write reconciliation; saved/unsaved/offline restoration, three cases; offline retained flight; no-op/disposed resume; 503 retry wait succeeds; terminal retry exhaustion despite unchanged label; no per-keystroke observe/typing capture). Hook one (beforeunload restored until resumed ACK). TopBar five logic cases (throwing Sign out anyway and Save and sign out, direct clean-owned throw, inline throw after cancelled save, composing message), plus two spacing/copy cases for navigation and sign-out. Existing conflict/replacement confirmation tests gained wrapper assertions. No assertions about other copy were changed; existing Stay/error behavior remains covered.

The combined 2B-2 and 2B-1 persistence Playwright invocation passed 19/19 (1.4m), with workers:1 and unchanged specs. No grouped-spec failure or skipped serial remainder occurred. No recovery functional spec was added to this narrower authorized run. The existing visual, projects, recovery and persistence visual invocations remain report-only, once each, with no update flag.

Report-only visual-shell: 18/18 passed (33.6s). Report-only projects visuals: 20/20 passed (27.7s). Each ran once without an update flag; no tracked image failure or PNG change.

Report-only recovery visuals: 24/24 passed (27.4s). Report-only persistence visuals: 20/20 passed (38.0s). All four visual invocations ran once with no update flag. Failing tracked images: NONE. Changed tracked PNGs: NONE. No snapshot candidate or baseline was generated.

Final scope checks: exactly 14 approved paths; original CSS, README and evidence prefixes preserved. EditorClient is a one-line optional resumeAfterFailedSignOut prop pass-through only. observe() and setComposing() match HEAD after newline normalization; no added render/keystroke work. The scoped action row uses the existing sp-3 = 12px token, flex-wrap:wrap, align-items:center and token top margin. Existing ModalDialog, SignOutButton/AccountMenu, ProjectSaveStatus, Part 2A, migrations/verification, document/model/reducer/command/history/validation, renderer/exporter/media/transcription, specs/fixtures/config/package files and all PNGs are untouched. Working/index whitespace checks PASS; final repository boundary/encoding/secret guards are rerun against the complete working tree after this final evidence text.

Commit split preserves the requested boundary: first seven files contain only items 1-3 and tests; second seven paths contain only dialog wrappers/spacing, sign-out copy and assertions (TopBar and its test appear in both commits); third contains only appended README/evidence. No commit is created until every report-only image passes. Ports 3000/3100/54329 were verified free before each browser invocation; runner-owned servers stop afterward and final ports/status are checked after commits.

NOT RUN: live Supabase, SQL/PostgreSQL/catalog checks, Supabase CLI, email, deployment or push. No .env.local or Test/.env was opened/read/printed. Existing owner-authorized runner env loading/local-stub overrides remain unchanged. Local mocks do not establish hosted auth invalidation/RLS/CAS, real lifecycle durability or owner visual approval.
