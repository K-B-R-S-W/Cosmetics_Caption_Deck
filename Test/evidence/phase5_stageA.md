# Phase 5 Stage A — Part 1: audit and plan

Date: 2026-10-27 (Asia/Colombo). Audited baseline: `b317507` (`fix: label transcription result as a draft needing review`); initial working tree clean. **PART 1 COMPLETE; PART 2 NOT IMPLEMENTED.** This is repository evidence and a proposal, not verification of deployed database state or hosted access controls.

Only this document and a one-line pointer in `phase3_status.md` are changed. No application code, migration, test, snapshot, secret file or operational configuration is changed. `AGENTS.md:1-13` and `CLAUDE.md:1` were read first. The installed Next.js 16.3.8 authentication guide, especially `node_modules/next/dist/docs/01-app/02-guides/authentication.md:1013-1137`, distinguishes proxy checks from authorization near the data source.

Owner defaults are settled: email/password Supabase Auth; public sign-up disabled; owner creates/invites accounts through Supabase Dashboard; no in-app administrator console; no cloud source-video storage; no credits/billing. Live concurrency and server bypass checks remain Stage 5G. Phase 4 remains closed by owner decision, with its recorded exceptions (`phase4_stageA.md:229-263`); this audit does not reopen or approve visual evidence.

## Evidence notation and limits

Migration references below use these exact repository paths, followed by line ranges:

- **M0**: `supabase/migrations/20261003000000_phase2_schema.sql`.
- **M1**: `supabase/migrations/20261003000001_cron_and_recovery.sql`.
- **M2**: `supabase/migrations/20261003000002_harden_security_and_cleanup.sql`.
- **MP**: `supabase/migrations/20261014080709_harden_profile_insert.sql`.
- **MC**: `supabase/migrations/20261014082501_make_storage_cleanup_retryable.sql`.
- **MR**: `supabase/migrations/20261015064700_phase2_step6_atomic_reservation.sql`.
- **ME**: `supabase/migrations/20261015074848_phase2_step7_executor_lifecycle.sql`.
- **MS**: `supabase/migrations/20261021044251_phase3_caption_presets_hardening.sql`.
- **M4**: `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql`.

The earlier October 3 cleanup fixes (`000003` through `000006`) must be read in migration order: their function bodies are subsequently replaced by MC, MR, ME and M4. Do not audit an obsolete function body as the final behavior. There are **11 application tables** created in the migration chain; Supabase-managed auth/storage/cron/vault tables are dependencies, not additional application tables. Grants inherited from hosted default privileges, remote custom policies, bucket drift, function ownership drift and applied-migration parity are **UNVERIFIED**. RLS policies and SQL grants are separate layers; an absent explicit grant is not proof of an effective denial on an existing Supabase project.

## 1. Audit findings

### a. Authentication, sessions, routes and caching

- `/` is a public landing page: `app/page.tsx:1-38` renders Sign In and no private data. It is not classified as protected by `lib/supabase/proxy.ts:14-19`. No requirement to make that landing page private follows from plan 10.2; keep it public.
- `/login` is public and force-dynamic. It verifies an existing user and redirects an authenticated visitor to a sanitized target (`app/login/page.tsx:10-31`). Credentials go to a server action using `signInWithPassword`, with length/format checks and generic failure mapping (`app/auth/actions.ts:14-51`; `lib/auth/loginState.ts:1-126`). Loading, field validation, invalid credentials, rate limiting and network failures already exist. Public registration and password reset routes do not exist. Login help currently directs password-reset requests to the administrator (`app/login/page.tsx:61-65`). Redirect defaults are `/editor`, not the planned dashboard (`lib/auth/redirectTarget.ts:1-36`; `components/auth/LoginForm.tsx:32-36`).
- `/editor` has two layers: proxy claims checks plus `requireVerifiedUser()` in the page (`app/editor/page.tsx:4-16`). `verifyUser()` calls Auth `getUser()`, checks `user.id`, and fails closed on errors (`lib/auth/session.ts:26-38`). A signed-out request cannot obtain the editor through the page even if it bypasses proxy matching. However, without the proxy, an `AuthenticationRequiredError` is thrown rather than converted into a login redirect by the page. This is a UX/failure-path gap, not demonstrated anonymous access.
- The optional `?project=` string is passed to the client without a page-level ownership lookup (`app/editor/page.tsx:11-15`). `requireOwnedProject()` exists but is used only in its unit test (`lib/auth/projectAccess.ts:22-29`; `projectAccess.test.ts:5-41`). Thus an authenticated user can render the empty editor shell for an arbitrary project ID. Current job endpoints check ownership; this is not evidence that foreign captions are loaded. Before project loading/recovery becomes authoritative, bind the page to an owned project and use identical missing/foreign denial.
- `/projects` and children are classified protected in the proxy, but there is **no `app/projects` route**. No dashboard or project CRUD API is implemented.
- The root proxy excludes APIs, dotted paths and selected prefetch requests (`proxy.ts:63-72`); the session helper independently excludes APIs (`lib/supabase/proxy.ts:22-27`). This is intentional only because handlers enforce auth themselves. Session refresh uses SSR `getClaims()`, writes refreshed cookies into the incoming request and forwards its cookie header downstream, then copies pending cookies and SDK cache headers to the outgoing response (`lib/supabase/proxy.ts:39-79`). The server client uses `await cookies()`; cookie writes from Server Components are caught because proxy owns refresh there (`lib/supabase/server.ts:5-24`). Browser clients use `createBrowserClient` with the publishable key (`lib/supabase/client.ts:1-10`).
- Every active API export is wrapped by `withVerifiedUser()`: presets list/create (`app/api/caption-presets/route.ts:20-59`), rename/delete (`[presetId]/route.ts:28-71`), duplicate (`[presetId]/duplicate/route.ts:22-47`); transcription reservation (`app/api/transcription/reservations/route.ts:67-97`), job status (`jobs/[jobId]/route.ts:40-77`), finalize and retry (`jobs/[jobId]/finalize/route.ts:28-56`, `retry/route.ts:28-56`), cancel (`cancel/route.ts:12-23`), latest project job (`projects/[projectId]/latest-job/route.ts:62-105`). Paths in parentheses are relative to the preceding API family. These return 401 to signed-out callers before handler work. Unsupported HTTP methods are framework responses, not private access.
- Exception: `app/api/transcribe/executor/route.ts:3-7` has no session requirement because it is now unconditionally disabled: POST returns 403 in production or 410 elsewhere, with `no-store`. A signed-out caller can reach that denial; it cannot transcribe. Do not describe it as a working SPIKE_SECRET endpoint.
- Job status and latest-job queries filter both ID/project and owner (`jobs/[jobId]/route.ts:23-28`; `projects/[projectId]/latest-job/route.ts:29-45`). Finalize/retry pass verified `user.id` into the executor; reservation/cancel pass it into privileged RPCs. These are independent handler checks, not proxy-only authorization.
- Authenticated API responses and auth-denial responses explicitly have `Cache-Control: no-store` (`lib/auth/routeHandler.ts:17-30`). The wrapper rethrows unexpected exceptions, so its header assignment does not cover framework-generated 500s. Login/editor force dynamic rendering; root layout reads request headers for the nonce (`app/layout.tsx:51`), so page output is request-dependent. Proxy copies cache-prevention headers when the SDK refresh callback supplies them, but has **no unconditional private/no-store policy** for session-handled pages without refresh (`lib/supabase/proxy.ts:41-79`). Therefore source supports uncached dynamic pages, but does not prove every authenticated HTTP response has the explicit cache contract requested by 10.2. Add deterministic headers and targeted offline checks; verify actual hosted headers later.
- Header sign-out already exists in the account menu (`components/editor/TopBar.tsx:115-140`; `components/auth/SignOutButton.tsx:15-60`). It calls local-scope sign-out and redirects to login (`app/auth/actions.ts:54-57`). The action ignores a returned Supabase sign-out error; thrown errors reach the button's retry state, returned errors do not. Stage 5B should complete this, not rebuild the menu.
- Dashboard-only facts cannot be verified here: disabling public/anonymous sign-in, account invitation/deactivation process, email provider/SMTP delivery, Site URL and redirect allowlist, password/recovery settings, session lifetime/revocation settings. No live auth test or Dashboard inspection was performed.

### b. Secrets and authorization

Application service-role key consumption is centralized in `lib/supabase/admin.ts:1-17`, protected by `import "server-only"`; sessions and refresh are disabled on that privileged client. Its application importers are reservation/status/cancel/latest-job server handlers, `lib/captions/presetServer.ts:1-3`, and `lib/transcription/supabaseExecutor.ts:1-5`. Preset repository reads/mutations include the verified owner predicate (`presetServer.ts:53,88-100,112-113,127-132`). The executor's claim/retry RPC receives the verified caller (`supabaseExecutor.ts:70-81`); subsequent internal job/lease operations are privileged and rely on that claim boundary.

The other runtime use is the cleanup Edge Function (`supabase/functions/cleanup-expired-media/index.ts:75-92`), which checks a separate `CLEANUP_SECRET` before constructing its privileged client. Service-role access also appears in Node-only live setup/teardown in `tests/auth-live.spec.ts:12-35`, `tenant-isolation.test.ts:38-81`, `caption-presets-live.test.ts:27-49`, `reservation-live.test.ts:127-132`, `transcription-executor-live.test.ts:124-129`, `transcription-executor-gate.spec.ts:470-472`, and `platform-spike.test.ts:50-52`. These tests were read, not executed. `.env.example:5-6` understates production usage by labeling the key for migrations/testing only; future documentation should acknowledge the existing server API and cleanup use.

A read-only TypeScript module-resolution traversal examined **37 `use client` roots** under app/components/lib. It found **zero reachable imports of `admin.ts`**, stopping at `use server` modules as framework server-action boundaries (four such traversal edges). Direct source searches also found no public service-role variable. The browser config references only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`lib/supabase/client.ts:5-9`). This is a static import-boundary finding, not inspection of a freshly built bundle. Existing committed-secret and offline-auth-stub guards are `lib/security/committedSecrets.test.ts:33-43` and `authStubBoundary.test.ts:16-20`.

No reviewed authorization decision uses user-editable metadata. The only production `raw_user_meta_data` reads populate a display name at account creation (`M0:47-53`), not a role, owner or privilege. Owners come from verified `user.id`/`auth.uid()`; privileged RPC caller IDs must continue to be server-derived. No `.env.local` or `Test/.env` was opened, and no environment presence/value checks were attempted.

### c. Data model, policies, grants and indexes versus 10.4

All 11 public application tables explicitly enable RLS. None has a repository policy granting anon access. For policies below, **S/I/U/D** mean SELECT/INSERT/UPDATE/DELETE; U lists both old-row `USING` and new-row `WITH CHECK`. Privileged `service_role` bypasses RLS, but still needs SQL privileges; source-level grants cannot establish effective hosted grants.

#### profiles

Columns: `id uuid PK/FK auth.users(id) ON DELETE CASCADE`, `display_name text nullable`, `created_at timestamptz NOT NULL default now()`, `updated_at timestamptz NOT NULL default now()` (`M0:12-17`). RLS enabled at M0:19. Authenticated S uses `auth.uid() = id`; U uses the same predicate in both clauses (M0:21-32). The original unsafe INSERT policy is **removed** by MP:1-16; there is no client I or D policy. Provisioning is the postgres-owned auth trigger with empty search path. The primary key indexes the only FK/ownership column; no missing FK index found.

Grants: MP explicitly revokes INSERT from PUBLIC/anon/authenticated; the auth admin receives INSERT and trigger EXECUTE (MP:13-19). Owner S/U grants and service-role table privileges are not explicitly normalized by this chain, so effective privileges depend on defaults. Plan match: display-only profile, no authorization metadata.

#### projects

Columns: `id uuid PK default gen_random_uuid()`, `owner_id uuid NOT NULL FK profiles(id) ON DELETE CASCADE`, `title text NOT NULL default 'Untitled Caption Project'`, `caption_document jsonb NOT NULL default {}`, `source_metadata jsonb NOT NULL default {}`, `version int NOT NULL default 1`, `created_at/updated_at timestamptz NOT NULL default now()` (`M0:75-84`). RLS at M0:88. Authenticated S/D use `auth.uid() = owner_id`; I checks it; U has it in **both** USING and WITH CHECK (M0:90-113). `idx_projects_owner_id` covers ownership/FK (M0:86); PK covers ID. Updated-at trigger exists (M0:115-118).

No explicit normalized anon/authenticated/service-role table grants are recorded. Policy intent is owner CRUD, but effective grants are unknown. Plan gaps: fingerprint is not a defined/validated field, metadata/document accept arbitrary JSON, no project status, no document-format version contract, no positive revision constraint, no atomic revision comparison/increment. There is no dedicated cloud source-video path column, but arbitrary metadata JSON is not an enforced allowlist. Existing `projects.version` must become an edit revision, distinct from the caption document's schema version.

**Deletion risk:** the owner D policy plus a deployment that grants DELETE permits deleting a project and cascading its jobs (M0:109-113,146-150). Objects are separate Storage resources; deletion does not call Storage API or preserve cleanup accounting. A removed job can lose the canonical path and capacity-release work. This is an inferred failure mode from schema/cleanup dependencies, not a live reproduction. Account deletion similarly cascades profiles/projects/jobs; the Dashboard deactivation/deletion checklist must account for media first.

#### user_usage_daily

Columns: `user_id uuid NOT NULL FK profiles(id) ON DELETE CASCADE`, `usage_date date NOT NULL default UTC date`, `reserved_count/completed_count int NOT NULL default 0`, `reserved_audio_bytes/completed_audio_bytes bigint NOT NULL default 0`, `updated_at timestamptz NOT NULL default now()`; composite PK `(user_id, usage_date)` (`M0:120-129`). RLS at M0:133; authenticated S only, `auth.uid() = user_id` (M0:135-139); no I/U/D policies. PK and `idx_user_usage_daily_lookup` cover user FK/ownership/date (M0:128-131), with a redundant lookup index rather than a missing FK index. No explicit client write revocation or complete grants normalization; RLS currently denies client writes. Privileged reservation/completion RPCs mutate counts atomically. No billing UI follows from this operational ledger.

#### transcription_jobs

Base columns (`M0:146-165`): `id uuid PK`, `owner_id uuid NOT NULL FK profiles`, `project_id uuid NOT NULL FK projects` (both cascade); `audio_path text` (now nullable via MC:12-13); `expected_audio_bytes bigint NOT NULL`, `actual_audio_bytes bigint nullable`; `status text NOT NULL default reserved`; `model text NOT NULL`; `attempt_count int NOT NULL default 0`; nullable `lease_owner text`, `lease_expiry timestamptz`, `error_code text`; `requested_at/created_at/updated_at timestamptz NOT NULL default now()`; nullable `uploaded_at/started_at/completed_at/expires_at timestamptz`.

Added columns, which must not be omitted from the audit:

- MC:3-10: `cleanup_pending boolean NOT NULL default false`, `cleanup_attempt_count integer NOT NULL default 0`, `cleanup_last_error_code text`, `cleanup_next_attempt_at timestamptz`, `cleanup_operator_alert boolean NOT NULL default false`, `cleanup_claim_token uuid`, `cleanup_claimed_until timestamptz` (remaining fields nullable).
- MR:81-85: `idempotency_key uuid`, `upload_deadline_at timestamptz`, `storage_reserved_bytes bigint NOT NULL default 0`, `storage_budget_released_at timestamptz`.
- ME:41-46: nullable `result_document/result_metadata jsonb`, `retry_available_until/usage_reservation_released_at/usage_completion_recorded_at timestamptz`.
- M4:3-8: nullable `source_bytes bigint`, `source_type text`, `source_duration_seconds double precision`, `execution_phase text`; `provider_attempt integer NOT NULL default 0`.

Final status permits reserved/uploading/queued/processing/completed/failed/expired/timed_out/cancelled (M4:19-21). Results only belong to completed jobs (ME:48-61). Source declarations have explicit all-null or all-present validation (M4:9-18).

RLS at M0:176: authenticated S only, `auth.uid() = owner_id` (M0:178-182); no browser mutation policies. MR:139-158 revokes table SELECT from PUBLIC/anon/authenticated and grants authenticated **only** `id, owner_id, project_id, expected_audio_bytes, actual_audio_bytes, status, model, attempt_count, error_code, requested_at, uploaded_at, started_at, completed_at, expires_at, created_at, updated_at, upload_deadline_at`. Paths, leases, cleanup claims, capacity accounting and later result columns are not in that grant. Sanitized result access is through authenticated server handlers. Other browser privileges are not exhaustively revoked by that SELECT-only statement; RLS denies mutation today, but grants should be made explicit. Service-role table access depends on effective defaults; mutation RPC EXECUTE is explicitly service-role-only (ME:645-657; M4:163-183).

Indexes cover both owner/project FKs, processing lease expiry and one active job per owner (M0:168-174), cleanup due (MC:65-67), owner/idempotency (MR:93-95), and retry eligibility (ME:63-65). No missing FK index found. No dedicated `expires_at` index or `(project_id, requested_at DESC)` latest-job index is added by the chain; measure query plans before deciding whether cleanup/latest-job filters need those additional indexes. The two independent FKs do not enforce `job.owner_id = project.owner_id`; reservation/claim functions check that relationship (ME:175 onward; M4:210 onward). Browser job writes remain denied; no need to rewrite executor RPCs in 5A.

#### caption_presets

Columns: `id uuid PK`, `owner_id uuid NOT NULL FK profiles ON DELETE CASCADE`, `name text NOT NULL`, `preset_document jsonb NOT NULL default {}`, `created_at/updated_at timestamptz NOT NULL default now()`; unique `(owner_id,name)` (`M0:189-197`). RLS at M0:201. Authenticated owner S/I/U/D policies; U has both predicates (M0:203-226). Owner FK index and unique-name index both start with owner (M0:196-199).

MS:5-79 enforces trimmed name length 1-60, JSON object, numeric embedded version and document size below 16,384 bytes; MS:81-138 serializes a 50-per-owner cap with a privileged trigger, fixed owner/search path and revoked browser EXECUTE. Application validation/migration is stricter than the SQL numeric-version shape. No explicit normalized table grants. Plan match: unique per-user name and embedded version already exist; preserve them. Name uniqueness is the current PostgreSQL text equality rule, not a new case-folded requirement.

#### cleanup_run_history

Columns: `id uuid PK default gen_random_uuid()`, `job_type text NOT NULL`, `status text NOT NULL CHECK running/completed/failed`, `items_processed int NOT NULL default 0`, `error_details jsonb nullable`, `executed_at timestamptz NOT NULL default now()` (`M1:8-15`). RLS enabled with **no client policies** (M1:19); no owner/FKs. `executed_at DESC` index (M1:17). No explicit normalized browser/service-role table grants. Intended operational-only; revoke browser table/column privileges explicitly, retaining required service-role INSERT for Edge run reporting (`cleanup-expired-media/index.ts:153-160`).

#### transcription_reservation_config

Columns (`MR:4-26`): `singleton boolean PK default true CHECK singleton`; positive `storage_allocation_bytes bigint`, `storage_budget_bytes bigint <= allocation`, `audio_byte_ceiling bigint < 50000000`; positive `rate_limit_count integer`, `rate_limit_window_seconds integer`; nullable positive `daily_job_limit integer`, `daily_audio_byte_limit bigint`; `active_upload_slot_seconds integer > 7200`, `orphan_retention_seconds integer > active slot`; `updated_at timestamptz NOT NULL default clock_timestamp()`. All except the two daily limits are NOT NULL. ME:32-39 adds `retry_window_seconds integer NOT NULL default 7200`, bounded 60-82800. RLS enabled, no client policies; PUBLIC/anon/authenticated ALL explicitly revoked; service_role SELECT explicitly granted (MR:54-56). No FK/owner index needed; PK covers singleton.

Seed defaults (MR:40-50): allocation 1,000,000,000 bytes, application budget 800,000,000, audio ceiling 16,777,216, five reservations per 60 seconds, daily limits NULL, upload slot 8,100 seconds, orphan lifetime 82,800 seconds (23 hours). These are repository seeds, not confirmed live settings. An 80% alert means 80% of the configured application budget (640,000,000 with these seeds), separate from budget being 80% of provider allocation.

#### transcription_storage_capacity

Columns: `singleton boolean PK default true CHECK singleton`, `reserved_bytes bigint NOT NULL default 0 CHECK >= 0`, `updated_at timestamptz NOT NULL default clock_timestamp()` (MR:58-62). RLS enabled, no client policies; PUBLIC/anon/authenticated ALL revoked; service_role SELECT explicitly granted (MR:64-66). No FK/owner index needed. Definer RPCs change capacity, including releasing it only after confirmed Storage deletion. Initial reconciliation counts existing objects plus missing active reservations (MR:97-127).

#### transcription_reservation_attempts

Columns: `id bigint GENERATED ALWAYS AS IDENTITY PK`, `owner_id uuid NOT NULL FK profiles ON DELETE CASCADE`, `attempted_at timestamptz NOT NULL default clock_timestamp()` (MR:68-72). RLS enabled, no client policies; browser ALL revoked; service_role SELECT explicitly granted (MR:77-79). `(owner_id, attempted_at DESC)` covers owner/FK (MR:74-75). Identity-sequence grants are not normalized explicitly; include them in the verification inventory and deny browser sequence use. Recovery prunes attempts older than a day.

#### transcription_execution_config and transcription_execution_slots

Config columns: `singleton boolean PK default true CHECK singleton`, `concurrency_limit integer NOT NULL default 4 CHECK 1-64` (M4:23-30). Slots: `job_id uuid PK/FK transcription_jobs ON DELETE CASCADE`, `lease_owner text NOT NULL`, `lease_expiry timestamptz NOT NULL` (M4:32-39). Both enable RLS, have no client policies, revoke PUBLIC/anon/authenticated ALL, explicitly grant service_role SELECT. Slots PK indexes its only FK; no separate lease-expiry index exists. Slot mutation functions are definer/service-role-only (M4:174-183). Retain the existing global concurrency model and deferred acceptance scope.

#### Overall grants and plan comparison

No migration creates `project_exports`; this is correct while cloud export retention is off. Normal MP4 downloads are local (`components/editor/EditorClient.tsx:709-711`). No application-owned table lacks RLS or an FK ownership index in the committed chain. The major grant gap is **incomplete explicit ACL normalization**, not a demonstrated cross-user SELECT leak. Specifically review inherited/default `TRUNCATE`, `REFERENCES`, `TRIGGER`, sequence and column privileges: RLS does not make every table privilege safe. Do not claim an actual hosted over-grant without catalog evidence. No migration here explicitly grants anon application-data access, but several original tables rely on deployment defaults for their privileges. Keep service-role access minimal and explicit without breaking existing trusted server operations.

### d. Storage

Only `transcription-audio` is created by repository migrations. M0:233-244 originally allowed 52,428,800 bytes and several audio MIME types; MR:129-135 replaces that with **private, 16,777,216-byte ceiling, `audio/wav` only**. The application config must remain below 50,000,000 bytes. No source-video, thumbnail or retained-exports bucket is created. This establishes repository intent, not absence of untracked buckets remotely.

M0:246-248 drops the three legacy owner upload/read/delete policies and no migration creates replacements on `storage.objects`. Consequently the intended model is **no direct browser Storage S/I/U/D**, even for an owner's own audio. Server-issued signed uploads are the scoped capability, not an owner-prefix policy granting broad uploads. Canonical paths are `user_id/project_id/job_id/audio` (MR:376-377); the server issues the token after reservation (`app/api/transcription/reservations/route.ts:26-60`), and the executor reads canonical job paths. A signed token is a bearer capability; do not equate token possession with a fresh user's session. Its path binding, replacement behavior and expiry need explicit negative coverage.

Keep uploads non-upsert and do not add owner SELECT/UPDATE policies merely to make overwrite work. In ordinary policy-backed upsert, INSERT plus SELECT plus UPDATE are required; that would broaden this deliberately restricted flow. Confirm policy names and **all effective storage policies** in the future read-only verification, since permissive policies combine and a remote extra policy could defeat repository intent. Storage deletion uses the Storage API (`cleanup-expired-media/index.ts:115-120`), not metadata SQL DELETE.

### e. Editor persistence today — Stage 5D only

The editor does **not** load/save the projects caption document, title or source metadata. `EditorClient.tsx:130` starts a local title; `:202-211` keeps caption state in a reducer; supplied project IDs start a fresh document. Source selection changes the title to a filename (`:451-456`). There is no project CRUD route or autosave request.

It is not accurate to say everything is purely local: presets persist separately, transcription results persist in job `result_document/result_metadata` (M4:288-299), and the client resumes the latest owned job (`EditorClient.tsx:794-821`; `lib/transcription/client.ts:646-665`). That can reconstruct a transcription result, **not the latest manually edited project**. The client also has sessionStorage recovery/idempotency helpers (`client.ts:203-261`), not a project-save system. Transcription completion does not update `projects.caption_document` or `projects.version`.

5D attachment: load the owned project server-side before initializing editor state; observe committed `captionState.present` changes and title/source metadata through a separate persistence coordinator. Debounce/coalesce committed edits, retain unsaved state on failures, and prevent latest-job resume from overwriting a saved edit. Never autosave pointer-preview frames. Save by project ID + verified owner + **expected edit revision**, atomically incrementing `projects.version`; return a visible conflict on a stale revision. `caption_document.version` denotes the document **format**, not an edit counter: comparing that schema version directly to `projects.version` cannot detect two tabs editing the same format. Store/validate schema version separately (or against the JSON field), and carry the loaded row revision alongside the document. This part proposes the contract only; no reducer, timing or executor changes are authorized.

### f. Local source recovery — Stage 5E only

`lib/media/sourceHandleStore.ts:1-3,25-80` implements IndexedDB database `captiondeck-local-source`, version 1, object store `source-handles`, keyed by project ID. It stores file handles, not cloud video bytes. `recoverSourceFile():107-127` queries read permission, requests it when prompted, returns fallback when denied/missing, and clears moved/deleted handles on failure. Picker support is Chrome-style `showOpenFilePicker` with MP4/MOV choices and unsupported/cancelled results (`:144-163`). The editor already saves/reloads/clears handles (`EditorClient.tsx:453-454,476-492,517-519`). Reuse these foundations.

`sourceFingerprint.ts:13-24,26-47,73-107` defines v1: size, lastModified, duration, dimensions, rotation, video/audio codecs and SHA-256 over labeled first/middle/last 1 MiB samples (one sample for files at most 1 MiB). It is bounded sample hashing, not a full-file hash or an adversarial identity guarantee. Normal probing precedes fingerprinting (`EditorClient.tsx:420-451`).

Missing: comparison against the project's saved fingerprint/technical metadata; reconnect state that keeps saved captions visible while media actions are disabled; a user-gesture retry for permission prompts; explicit replace-source confirmation and timing revalidation. Currently a recovered or newly picked file is simply probed/fingerprinted and accepted. Handle keys are project-only, not account-scoped; authorize the project **before** triggering recovery and review shared-browser/sign-out behavior in 5E. No permission prompt is evidence of server ownership.

### g. Existing access-control coverage and missing negatives

Read, **not run**:

- SQL text contracts: `lib/security/profileInsertMigration.test.ts:24-55` (unsafe profile policy removal, grants, function hardening); `storageCleanupMigration.test.ts:20-91` (claims, retry, privilege and verification contracts); `reservationMigration.test.ts:36-158` (limits, paths, serialization, safe job columns, no Storage mutation); `executorLifecycleMigration.test.ts:38-153` (ledger markers, lease/retry, RPC privileges); `captionPresetMigration.test.ts:12-42` (constraints/cap); `lib/transcription/hardeningMigration.test.ts:5-20` (slots/cancel/RLS). They inspect selected migration strings, not actual database policies or query execution.
- `lib/auth/projectAccess.test.ts:5-41` checks owned success and identical missing/foreign 404 via a mocked reader. The production page currently does not call that helper.
- `session.test.ts`, `routeHandler.test.ts`, `redirectTarget.test.ts`, `lib/supabase/proxy.test.ts` and auth component tests cover verification/denial, no-store, sanitized redirects and UI states. Existing route suites cover reservations, cancellation, finalize, latest-job and preset denial; mocks do not establish database isolation.
- Opt-in `tests/tenant-isolation.test.ts:114-480` checks anon reads/project insert/storage denial, profile insert restrictions and owner update, foreign project read/update/delete, spoofed/transferred owner, limited preset read isolation, usage read/direct-write denial, job read/direct insert and active uniqueness, denied direct audio upload and foreign download. It accepts both sanitized results and some older empty-array assumptions; grant changes can legitimately turn an empty result into a 42501 error. Assert denial and unchanged victim data, not only one transport shape.
- `tests/reservation-live.test.ts:220-600` covers missing/foreign projects, canonical paths, concurrency/idempotency, rate/quota/capacity, RPC denial, safe columns, token path/MIME and cleanup accounting. `tests/caption-presets-live.test.ts` adds cross-user denial, constraints and cap. No claim of a new live pass is made.
- `playwright.live-auth.config.ts:3-13` selects only `auth-live.spec.ts`, starts `npm run dev`, and requires explicit `RUN_LIVE_DB_TESTS=1` (`auth-live.spec.ts:5-10`). That test provisions an account, logs in/out, checks editor redirect and rejects public signup (`:35-61`). It is not a full A/B route isolation suite. Its direct Sign out button lookup may need to open the existing account menu first (`TopBar.tsx:115-140`); check during 5B before treating the suite as current acceptance.

Missing acceptance matrix: for anon/A/B, assert positive own operations plus foreign/missing non-enumeration for project list/get/create/spoof/update/reassign/delete/duplicate/export, project-param editor requests, and every direct API. Prove victim rows unchanged after denied mutation, private objects absent from listing/download/signing, denied overwrite/upsert/move/copy/delete and malformed/foreign paths, wrong-path signed token, replay/expiry and MIME/size limits. Add usage/job mutation variants, hidden-column and sequence denial, internal config/capacity/slot/history denial, revoked/expired-session paths and refresh no-store headers. No retained-cloud export endpoint exists; test its denial when introduced, and test owned document loading that feeds today's local export. Offline unit tests and SQL contracts can be added in Part 2; deployed A/B evidence and the deferred four-account/race/server-bypass checks belong to 5G under separate authorization.

### h. Retention and operations inventory — Stage 5F

- M1:237-238 schedules five-minute `recover_stale_leases` and hourly `trigger_cleanup_edge_function`. Later migrations replace function bodies while preserving these schedules. Trigger code reads URL/key from Vault; current setup guide documents matching Edge `CLEANUP_SECRET` and gateway configuration (`supabase/README.md:7-68`). Hosted schedules, credentials and recent successful runs are not inspected.
- MR:40-50 seeds a 23-hour abandoned expiry and 2h15m upload slot; reservations derive deadlines from config (ME:251-273). Recovery and cleanup serialize state and use durable claim/retry markers. MC:65-67 indexes due cleanup; MC:226-235 records retry/backoff and sets an operator-alert flag after five failures. Flags/history are **not delivered administrator emails**.
- Edge cleanup authenticates, expires up to 50 jobs, claims up to 50 work items for 300 seconds, removes objects through Storage, records success/failure and run history (`cleanup-expired-media/index.ts:75-160`). `cleanup.ts:37-99` keeps deletion/state failures retryable. It uses durable due work/SKIP LOCKED, not a separate persisted pagination cursor. Success clears paths; capacity release is guarded by release-once markers in MR and subsequent lifecycle functions.
- Successful transcription immediately attempts cleanup (`lib/transcription/executor.ts:574-587`). Failed jobs can deliberately retain audio for the configured retry window (ME:32-39; M4:350-384), instead of deleting on every failure immediately as the literal 10.6 wording suggests. Cancellation enqueues cleanup, with reserved/uploading deletion delayed at least through the upload capability deadline to avoid a late-upload orphan (`M4:125-128`). Document these existing retry/capability exceptions in 5F and test them; do not silently remove retry support to satisfy wording.
- Budget blocking already exists: configuration and atomic capacity reservation (MR:362-421). What is missing is 80%-of-budget notification, recovery threshold/deduplication, overdue >24h notification and a transactional email delivery path using `ADMIN_ALERT_EMAILS`. Searches found that variable only in `.env.example:16`, not application/Edge alert code.
- No generated-thumbnail/retained-export storage or 72-hour expiry path exists. If retained media remains off, mark those acceptance cases not applicable with an explicit owner decision rather than introducing cloud export storage. If dashboard thumbnails are retained, implement their expiry separately in 5F. Exact expiry/Expires soon UI is absent. Caption documents must remain after media expiry, and project deletion needs a durable cleanup workflow before removing its rows. Healthy-scheduler 24h SLO is not proven by an hourly cron declaration.

### i. Issues and other relevant repository evidence

`Issues.md` is currently **zero bytes**, so it supplies no active account/project/storage findings. The authoritative scope is `Test/implementation_plan.md:616-723`; sections 10.1-10.7 describe the remaining login/dashboard/persistence/source/retention acceptance work. `phase3_status.md` records prior owner migration/preset evidence but does not establish current remote parity. `phase4_stageA.md:248-254` explicitly keeps security/Cron evidence partial, live four-account concurrency and server bypass not run, and saved/reloaded provenance incomplete. `supabase/verification/{checkpoint1_readonly,step6_readonly,step7_readonly,phase3_presets_readonly}.sql` are existing verification assets, not execution evidence for this audit. `supabase/README.md` still describes the spike as secret-gated; the current route is disabled everywhere. Avoid carrying that stale operational description into 5A conclusions.

## 2. Gaps ranked by risk

1. **HIGH — deployment isolation unproven and ACL normalization incomplete.** The repository has owner RLS, but effective defaults/column privileges/custom policies/applied state remain unknown. Potential broad privileges such as TRUNCATE need catalog verification and explicit revocation. No current tenant leak is demonstrated.
2. **HIGH — project deletion can discard media cleanup/accounting state.** With effective DELETE grants, cascade removes the jobs needed for durable cleanup. Contain direct browser deletion in 5A; deliver cleanup-aware deletion in 5C/5F before enabling Delete. Dashboard account deletion needs the same operational care.
3. **HIGH — edits are not durably saved and concurrent edits have no revision check.** Job replay is not project persistence. Distinguish schema version from revision; implement in 5D.
4. **HIGH — editor project IDs are not checked at the page boundary.** Bind supplied IDs to verified owners before loading or local-source recovery; current APIs independently deny foreign access.
5. **MEDIUM — page cache/refresh and proxy-bypass denial UX lack a complete explicit contract.** Dynamic pages and API no-store exist; add unconditional private no-store headers where sessions are handled and a page-level login redirect.
6. **MEDIUM — project schema contract is incomplete.** Add nullable legacy-safe fingerprint/schema-version fields, validated status/document/metadata/revision shape and dashboard query index; do not invent cloud video paths.
7. **MEDIUM — full object/direct-API negative matrix absent.** Static and mocked checks cannot close live acceptance. Preserve 5G gates and add meaningful offline regressions now.
8. **MEDIUM — alerts, retention exceptions and derived-media expiry remain incomplete.** Existing budget/retry/cleanup code is substantial; email delivery, operational SLO proof and 72h/expiry UI remain 5F/5G.
9. **LOW/MEDIUM — account completion and source replacement UX.** Reset/invitation completion, returned sign-out errors, dashboard redirects, fingerprint comparison and shared-browser handle recovery remain 5B/5E.

## 3. Proposed Phase 5 sub-stages

Confirm **5A foundations; 5B login completion; 5C dashboard; 5D persistence; 5E source reconnect; 5F retention/alerts; 5G acceptance/closeout**, with these bounded amendments:

- **5A Part 2:** page-level auth/owned-project boundary, explicit cache contract, additive ownership/data-model hardening, least-privilege grants and read-only policy verification asset. Add offline tests only; no dashboard, autosave or executor changes.
- **5B:** retain existing sign-in states/header account menu; add reset request and recovery/invite completion, error handling and administrator checklist. Set the eventual default destination to `/projects` only when 5C supplies that route; until then preserve a working target. No public sign-up or magic-link option.
- **5C:** owned project CRUD/dashboard and local-only New Project, including ownership-scoped duplicate. Delete must preserve cleanup work before row removal; do not ship raw cascading DELETE. Agree its service/RPC contract before enabling the action. Persistence integration follows in 5D; no placeholder promise that edits already save.
- **5D:** owned load, autosave state, atomic expected-revision save, two-tab conflicts and job-resume precedence. Reuse the Unicode-canonical document model without renderer/export/timing changes.
- **5E:** saved fingerprint comparison, permission/picker fallback and explicit replace-source/timing revalidation. Keep captions visible while the local source is unavailable.
- **5F:** durable deletion completion, delivered/deduplicated capacity/cleanup alerts, confirmed temporary-audio retry/capability exceptions, optional thumbnail retention and expiry UI. Retained exports default off.
- **5G:** deployed A/B/anon direct API and Storage matrix, session/cache/recovery tests, actual Cron/retention/alert/capacity proof, owner visual/keyboard acceptance and Phase 4 deferred **four-account concurrency, fifth waiting/last-slot race/60s timeout/killed-invocation recovery and server-side declaration bypass** checks. These remain mandatory before production release; this document does not waive them.

## 4. Planned files and changes — Stage 5A Part 2 only

This is a concrete proposed allowlist for a later implementation request, not authorization granted by this audit. No file below except the two evidence documents is changed now.

### Application and offline tests

- `app/editor/page.tsx`: catch only the auth-required condition and redirect to sanitized login; verify an optional supplied project ID before rendering EditorClient. Missing/foreign IDs return the same not-found result. Preserve the no-project editor shell and force-dynamic rendering. Do not hydrate saved documents yet.
- **New** `lib/auth/protectedPage.ts` and `lib/auth/protectedPage.test.ts`: server-only page guard that reuses `requireVerifiedUser`, maps auth failures to login and propagates unrelated failures; test proxy-independent denial and safe return targets with mocked dependencies.
- **New** `lib/projects/projectAccessServer.ts` and `lib/projects/projectAccessServer.test.ts`: server-only request-scoped session-client adapter for `requireOwnedProject`, using explicit `id,owner_id`, ID + owner filtering and non-enumerating denial. Use the user's client/RLS for this read, not a new service-role path. Test foreign/missing, own and backend failure cases.
- `lib/auth/projectAccess.test.ts`: extend the existing reader contract tests with caller-ID forwarding and unchanged denial semantics, avoiding duplicate tests of the adapter.
- `lib/supabase/proxy.ts` and `lib/supabase/proxy.test.ts`: set private/no-store cache prevention on session-handled continuations/redirects regardless of whether refresh occurs; preserve all refreshed cookies, SDK headers, CSP continuation and matcher exclusions. Cover refresh/no-refresh/signed-out cases. No global API matcher expansion.
- **New** `lib/security/clientServerBoundary.test.ts`: reusable static module graph regression for privileged client reachability, honoring server-action and type-only boundaries; reject public secret variable names without reading real env files. Include an intentional unsafe graph fixture in memory so the guard itself is meaningful.
- **New** `tests/phase5-route-protection.test.ts`: offline route/page contract checks for current handler exports, disabled spike and editor page integration, with anon/missing/foreign/owner cases and no-store assertions. Do not duplicate all existing preset/executor tests or start a browser/server.

### One additive migration

Logical name: **`phase5_stage_a_foundations`**. Planned exact filename shape: `supabase/migrations/<CLI-generated-timestamp>_phase5_stage_a_foundations.sql`. The timestamp cannot honestly be fixed in this read-only part without generating a migration. In Part 2, run the installed CLI's local `migration new phase5_stage_a_foundations` after checking help; record that single generated exact filename before editing it. No speculative timestamp is a committed artifact.

Contents, with idempotent guards and a transaction:

1. Alter existing `projects`, never recreate it. Add nullable `source_fingerprint jsonb`, nullable `document_schema_version integer` and `status text NOT NULL default 'draft'`. Fingerprint is v1 metadata/sample hash when known; NULL means a legacy project must reconnect before validation. Do not hash media in SQL. Schema version is distinct from existing positive integer `version` (the future edit revision).
2. Add named, catalog-guarded constraints: positive edit revision; positive schema version when supplied; caption/source metadata JSON objects; fingerprint NULL or a validated v1 object; schema-version/embedded-document-version agreement when supplied; project status `draft` or `ready`. Runtime processing state remains derived from latest jobs, not a second executor-owned state machine. Reject recognized cloud source-video path keys in the project's metadata contract; future server validation must use a metadata allowlist. This cannot prevent a malicious user placing arbitrary text in their own captions and is not a claim of arbitrary JSON content scanning.
3. Preflight existing rows and fail with identifiers/counts only if incompatible; do not silently overwrite documents/fingerprints, invent metadata or coerce malformed rows. Permit the legacy empty `{}` caption document with NULL schema version until 5D loads/migrates it. Add guarded constraints NOT VALID then VALIDATE in the reviewed application window; never interpret a repeat execution as permission to reset owner data.
4. Add `idx_projects_owner_updated_id` on `(owner_id, updated_at DESC, id)` for scoped dashboard ordering. Existing FK indexes already suffice; avoid redundant owner/FK indexes and do not drop older indexes in this stage.
5. Explicitly normalize PUBLIC/anon/authenticated **table and existing column** privileges on all 11 application tables; do not forget privileges surviving table-level REVOKE. Authenticated allowlist: profiles SELECT and UPDATE(display_name); projects SELECT, INSERT of owned editable fields and UPDATE of editable fields (exclude ID/owner/timestamps), **no direct DELETE**; presets owner CRUD with protected ID/owner on UPDATE and existing cap/unique/version policies; usage SELECT only; jobs exactly the existing MR safe-column SELECT; internal history/config/capacity/attempt/slot tables no client privileges. Revoke browser TRUNCATE/REFERENCES/TRIGGER and identity-sequence use. Do not expose new job result/path/lease/progress columns. Retain required schema USAGE and auth-trigger privileges.
6. Retain existing owner policies, including both USING and WITH CHECK on updates. Remove the project's direct DELETE policy while direct deletion is disabled. Do not weaken Storage policy restrictions or add broad upload/upsert permissions. Treat unexpected pre-existing policies/grants as a preflight failure requiring review, rather than silently dropping arbitrary remote objects.
7. Explicit service-role minimums compatible with current callers: profiles SELECT for trusted lookup; projects SELECT/INSERT/UPDATE/DELETE for existing live fixture setup/teardown and future controlled server flows; presets CRUD; usage and jobs CRUD for current trusted setup/lifecycle; cleanup history SELECT/INSERT; operational config/capacity/attempt/slot SELECT, with mutation through current postgres-owned definer RPCs; identity sequence USAGE/SELECT only as required by trusted operations. Preserve auth admin trigger access, existing service-role-only function EXECUTE grants, function owners/search paths and provider-managed roles. Inventory actual current trusted consumers before reducing effective rights; do not blanket-revoke service-role RPCs or alter executor SQL bodies.
8. No project_exports table/bucket, cloud video column/bucket, new quotas, changed retry windows, cron changes or transcription function rewrites. Atomic save/revision-increment enforcement belongs to 5D; this migration establishes its fields, not autosave correctness. Notify PostgREST to refresh schema after the transaction.

The proposed migration name is exact; its timestamp and therefore full path must be resolved in Part 2. This is the only path placeholder in the planned implementation allowlist.

### SQL contracts, verification and documentation

- **New** `lib/security/phase5FoundationsMigration.test.ts`: resolve the unique migration suffix; verify additive/idempotent schema, nullable legacy handling, both owner predicates, complete table/column/sequence revokes and grants, preserved safe-job whitelist and privileged RPC boundary, no source-video/export bucket and no Storage metadata writes. Read-only static contracts do not claim SQL execution/idempotence proof.
- `lib/security/reservationMigration.test.ts`: extend final-chain checks to ensure the new ACL normalization cannot expose hidden job fields; preserve existing reservation/bucket assertions.
- `tests/tenant-isolation.test.ts`: extend the existing opt-in suite with explicit affected-row/error assertions and unchanged-victim verification, project deletion denial, owner transfer denial, internal tables/hidden columns/sequence denial, preset mutation negatives, Storage list/update/upsert/delete denial. Update anon expectations for explicit grant denial. **Author but do not run live** in Part 2 unless separately authorized. Keep all existing opt-in gates; fixtures must use admin cleanup now that browser project DELETE is denied.
- **New** `supabase/verification/phase5_stage_a_readonly.sql`: SELECT-only catalog report of all 11 tables, RLS/policies with USING/WITH CHECK, table/column/sequence ACLs, effective role privileges, FK index coverage, constraint validation, function ownership/search paths/EXECUTE ACLs, bucket limits and every Storage policy. Include invalid legacy counts without row content or secret values. Read Vault secret names/presence only if necessary; never decrypted values. No temporary tables, helper creation, writes or function calls with side effects.
- `supabase/README.md`: add owner application/verification steps and Dashboard-only account controls; correct disabled-spike description and production privileged-client explanation. No actual secret settings or operational execution.
- `Test/evidence/phase5_stageA.md`: append exact filename, final changes, offline gate counts and NOT RUN/live boundaries after Part 2. `Test/evidence/phase3_status.md`: update only its Phase 5 pointer/status line. `Issues.md`, implementation_plan, snapshots and all renderer/exporter/template/style/font/timing/executor sources remain outside the Part 2 allowlist.

### Owner application commands — written, NOT RUN

After Part 2 implementation/offline review and separate owner decision to apply remotely:

```powershell
# Discover installed syntax before running an operational command.
npx supabase --help
npx supabase db push --help
npx supabase migration list --help

# Confirm the intended linked project through existing non-secret owner records.
# Do not print access tokens, connection strings or environment values.
npx supabase migration list --linked
npx supabase db push --linked --dry-run
# STOP if anything other than the reviewed foundations migration is pending.
# Run phase5_stage_a_readonly.sql in Dashboard SQL Editor before applying;
# review ACL drift and invalid-row counts, then take an owner-managed backup.
npx supabase db push --linked
npx supabase migration list --linked
# Run the same SELECT-only verification file again in Dashboard SQL Editor.
```

These future remote commands are explicitly **not performed in Part 1**. Check help against the installed CLI before adopting flags. Do not use `--include-all`, reset databases, auto-link another project, execute inline credential SQL or apply an unreviewed pending migration. True repeat-application/idempotence testing belongs on a disposable database under separate authority; never replay DDL on the live project merely to test it. Capture redacted parity/check results, not secrets. No Edge deployment or Gemini call is required by 5A.

## 5. Risks, latency, conflicts and side effects

- Part 1 changes documentation only; no runtime latency or test-behavior change. The approximately **1,527 Vitest tests** are the owner's supplied baseline, not a fresh count or pass from this audit.
- Part 2 adds an Auth verification call already performed by the editor plus one ownership query when project is supplied; avoid double verification in the helper. Proxy retains getClaims refresh. Ownership index exists; additional dashboard ordering index adds write/storage cost. No paid model or audio path hop is added. Measure actual latency later; do not invent millisecond estimates.
- Explicit no-store reduces reuse of session-bearing HTML and may increase repeated request work; API polling is already no-store. Preserve refreshed cookies and CSP/nonces together, including redirects. Distinguish HTTP cache protection from client navigation state; sign-out/router behavior remains a 5B acceptance concern.
- DDL/constraint validation/index creation and ACL changes can briefly lock tables or cause PostgREST schema-refresh transients. Run invalid-row preflight, apply in a low-activity window, and fail closed on incompatible legacy data. Backups and a forward corrective migration are preferable to deleting saved data or automatic rollback.
- Most significant intentional behavior change: authenticated direct project DELETE is disabled pending cleanup-aware deletion. Existing tenant-isolation negatives and live fixture teardown must reflect this. Server test cleanup already uses service role. No delivered dashboard currently depends on browser DELETE.
- Table-level revokes alone can leave column grants; explicit allowlists must handle both. Conversely broad service-role revokes can break job status, presets, Edge run reporting and live fixture provisioning. Preserve named trusted operations and RPC EXECUTE; static contract coverage must inspect the final chain.
- The new project fields are additive and nullable where legacy data is unknown. Do not require every old `{}` document to match today's schema or seed a fake fingerprint. Do not equate `projects.version` with the caption schema constant. Keep Unicode documents canonical and source handles browser-local.
- Existing SQL tests often assert specific historical migrations. Extend them for final-state invariants; do not weaken unrelated quota/lease/path assertions or broadly rewrite snapshots to obtain green results. The live auth test's `/editor` redirect/menu assumptions will need focused 5B changes. Keep Stage 5G deferred gates separate from offline pass counts.
- Retention tension is explicit: failed-audio retry and late signed-upload safety differ from the literal immediate-deletion wording. Resolve the documented exception in 5F without modifying executor logic in 5A. Dashboard account deletion can cascade away cleanup work; disabling access is safer until the owner has completed cleanup.

Planned Part 2 offline validation: targeted auth/SQL-contract/route tests, then typecheck, lint and full **offline** Vitest with live/paid flags unset. Inspect scripts/config for env-loading and opt-in behavior first. No browser visual capture, snapshot approval, live tests, SQL execution, deployment or Gemini call follows automatically from approving the local Part 2 patch. Report exact passes/skips/failures then; do not reuse today's estimated baseline as a result.

## 6. Questions for the owner (recommended defaults)

These are design choices for the next implementation; settled account defaults are not asked again.

1. **Contain direct project deletion in 5A until cleanup-aware deletion exists?** Recommended: yes; revoke browser DELETE now, implement durable deletion before enabling the 5C action. This intentionally changes direct Data API behavior and protects media accounting.
2. **Approve the project schema contract?** Recommended: existing `version` is the edit revision; nullable separate document schema version and v1 fingerprint support legacy rows; persisted status is draft/ready, while processing state comes from jobs. Do not add competing executor status writes in 5A.
3. **Retain cloud exports or thumbnails?** Recommended: cloud exports remain off, no project_exports table/bucket; decide whether thumbnails need cloud retention during 5C. Prefer local placeholders initially, with 72-hour cleanup only if retained thumbnails are enabled in 5F.
4. **How should 5D handle stale-tab saves?** Recommended: reject with a visible conflict and offer reload/copy of unsaved work; never silently overwrite or auto-merge timing/style documents. Keep this out of 5A implementation.
5. **Which transactional email provider should 5F use, and what alert reset threshold?** Recommended: use an owner-approved existing provider, alert at 80% of application budget and re-arm below 70%; retain durable deduplication/retry and separate overdue-cleanup alerts. Provider is not selected by this audit.
6. **Accept documenting existing failure-retry and pending-upload deletion exceptions in 5F?** Recommended: preserve the bounded retry window and signed-upload deadline safety, keep the healthy-scheduler abandoned-audio SLO, and test the exact terminal-state rules in 5G. Do not change retry/executor behavior in 5A.

## 7. NOT RUN

- Application implementation, migration creation/application/replay, test creation/modification or Stage 5B work.
- Any live or offline test suite, typecheck, lint, build, dev server, browser/Playwright session or snapshot capture/update/approval.
- SQL of any kind, including SELECT-only verification; local or remote database connections; Supabase CLI commands of any kind (including linked migration listing).
- Dashboard inspection/settings changes, account provisioning/invitation/deletion, object upload/download/deletion, signed-link generation, Cron/Edge invocation or alert delivery.
- `.env.local` / `Test/.env` reads, environment value/presence inspection or secret output.
- Gemini calls, paid platform gates, four-account concurrency/races, server-side declaration bypass, deployment, push or production-readiness certification.

Performed only: source/document reads, static source/import analysis, official documentation lookup, documentation diff/whitespace/scope checks, and the requested docs-only commit. Official references consulted: [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Storage access control](https://supabase.com/docs/guides/storage/security/access-control), and [SSR clients](https://supabase.com/docs/guides/auth/server-side/creating-a-client?queryGroups=framework&framework=nextjs). The changelog markdown endpoint could not be read by the web tool (unsupported content type); no implementation API decision relies on it.

**STOP: Part 2 requires a subsequent implementation instruction. No foundation, login, dashboard, persistence or retention feature has been implemented by this audit.**
