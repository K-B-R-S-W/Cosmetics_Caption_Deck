# Phase 5 Stage 5F - Part 1: cleanup-safe Delete, retention and alerts audit and plan

2026-10-29, Asia/Colombo. Audited HEAD: `be948f2`. Read AGENTS.md and CLAUDE.md first. This is a repository audit and proposal, not implementation, applied-catalog verification or production acceptance. Owner context says 5A-5E are complete; that does not independently prove hosted state. No SQL, CLI, server, browser, test, email, alert or deployment was run. No env file was opened. The Supabase and Postgres best-practices skills informed privilege and lock review; the owner's offline restriction takes precedence over their online/runtime verification workflows.

Initial `git status --short` contained the following fifteen unstaged modifications. They belong to the pending, separately approved-for-authoring **Change video** task, whose image approval/commit is still separate. This audit leaves their bytes, staging and history untouched:

```text
 M components/editor/SourceReconnect.test.tsx
 M components/editor/SourceReconnect.tsx
 M tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-dark-desktop-production-csp-win32.png
 M tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-dark-mobile-production-csp-win32.png
 M tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-light-desktop-production-csp-win32.png
 M tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-light-mobile-production-csp-win32.png
 M tests/source-reconnect-visual.spec.ts-snapshots/polish-source-audio-notice-dark-desktop-production-csp-win32.png
 M tests/source-reconnect-visual.spec.ts-snapshots/polish-source-audio-notice-dark-mobile-production-csp-win32.png
 M tests/source-reconnect-visual.spec.ts-snapshots/polish-source-audio-notice-light-desktop-production-csp-win32.png
 M tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-dark-desktop-production-csp-win32.png
 M tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-dark-mobile-production-csp-win32.png
 M tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-light-desktop-production-csp-win32.png
 M tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-light-mobile-production-csp-win32.png
 M tests/source-reconnect.spec.ts
```

Authority re-read now: `Test/evidence/phase5_stageA.md:160-167,187-195` assigns durable deletion, retry/capability exceptions and alerts to 5F, leaving real acceptance to 5G. `Test/evidence/phase5_stageD.md:159-165,177-179` separates Duplicate from jobs/media and keeps Delete disabled. `Test/evidence/phase5_stageE.md:182-195,330-348` preserves account-scoped local recovery, sign-out semantics and the boundary that reconnect does not mutate job accounting. Historical observations are not treated as current code. Every source range below was checked in this working tree.

Citation shorthand (all repository files, never hosted evidence):

- **S0** = `supabase/migrations/20261003000000_phase2_schema.sql`.
- **CR** = `supabase/migrations/20261003000001_cron_and_recovery.sql`.
- **CH** = `supabase/migrations/20261003000006_remove_spike_test_hooks.sql`.
- **SC** = `supabase/migrations/20261014082501_make_storage_cleanup_retryable.sql`.
- **R6** = `supabase/migrations/20261015064700_phase2_step6_atomic_reservation.sql`.
- **E7** = `supabase/migrations/20261015074848_phase2_step7_executor_lifecycle.sql`.
- **H4** = `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql`.
- **A5** = `supabase/migrations/20261027052751_phase5_stage_a_foundations.sql`.
- **C5** = `supabase/migrations/20261027113758_phase5_stage_c_project_mutations.sql`.
- **DUP** = `supabase/migrations/20261028100000_phase5_stage_d_project_duplicate.sql`.
- **E5** = `supabase/migrations/20261028100001_phase5_stage_e_source_identity.sql`.

## 1. Verified current behavior

### 1.1 Complete relationship and deletion inventory

The migration chain defines eleven application tables. Searches of all repository migrations found the following foreign keys; no subsequent migration replaces these project/job cascade rules. Storage objects are linked by a canonical path, **not** a project/job foreign key.

| Table / owned data | Link and ON DELETE rule | Deletion/accounting consequence and evidence |
| --- | --- | --- |
| profiles | id -> auth.users.id, CASCADE | Account removal can initiate the whole chain. S0:12-17. |
| projects | owner_id -> profiles.id, CASCADE | Contains document, title, source summary, revision; A5 adds schema version, status and nullable fingerprint. S0:75-84; A5:106-109. |
| transcription_jobs | owner_id -> profiles.id and project_id -> projects.id, both CASCADE | Project deletion removes the only durable per-job object path, cleanup state, results and release markers. S0:146-166; SC:3-10; R6:81-95; E7:41-46. |
| transcription_execution_slots | job_id -> transcription_jobs.id, CASCADE | Deleting jobs also removes concurrency slots, but does not cancel a remote provider invocation. H4:32-39,138-149. |
| user_usage_daily | user_id -> profiles.id, CASCADE; key user/date | No project FK. Project removal leaves these aggregates but does not itself release reservations. S0:120-129; E7:5-22. |
| transcription_reservation_attempts | owner_id -> profiles.id, CASCADE | Account-level rate history, not project reservations; no job/project FK. R6:68-79. |
| caption_presets | owner_id -> profiles.id, CASCADE | Independent account data, no project FK; project Delete must not touch it. S0:189-197. |
| transcription_reservation_config | singleton, no FK | Limits, retry/expiry windows; not deleted with projects. R6:4-26; E7:32-39. |
| transcription_storage_capacity | singleton, no FK | Global reserved byte total, not a physical Storage measurement. R6:58-66,623-659. |
| transcription_execution_config | singleton, no FK | Existing four-slot default; no deletion relationship. H4:23-30. |
| cleanup_run_history | standalone UUID/history row, no owner/job/project FK | Run status/count/error JSON and execution time, not an independent object-cleanup ledger. CR:8-19. |
| storage.objects / private transcription-audio bucket | path string in jobs, no application FK | Deleting SQL metadata/rows is not a Storage object delete. S0:233-248; E7:247-258 for current path creation; Edge index.ts:116-131 cited in 1.2. |

No separate reservation table holds per-project reservations: those are job columns plus account/global counters. No application exports, retained thumbnails, deletion ledger, trash or purge table exists in the migration inventory. The dashboard thumbnail is a local CC placeholder (`components/projects/ProjectCard.tsx:20-23`). MP4 export is a client Blob/object-URL download (`components/editor/EditorClient.tsx:705-708`). There is no cloud source-video/export retention system to delete or extend in this scope.

### 1.2 Temporary audio lifecycle, current retention and ledgers

- Trusted reservation calls `reserve_transcription_media` with the verified account; the route then creates a signed upload URL with `upsert:false` (`app/api/transcription/reservations/route.ts:22-58`). Current SQL path is `<owner>/<project>/<job>/audio` (E7:247-258). Reservation and signed-token mint are separate operations; there is a potential delete-between-reservation-and-token-mint race to cover, not a demonstrated live failure.
- R6:40-50 seeds a 1,000,000,000-byte allocation, 800,000,000-byte budget, 16,777,216-byte per-audio ceiling, five reservation attempts/60 seconds, nullable daily limits, 8,100-second active upload window and 82,800-second abandoned retention (23h). E7:32-39 adds a 7,200-second retry default. These are repository seed/default values; current hosted configuration is unknown. No quota or billing change is proposed.
- Reservation locks the profile, may replay a prior job, locks configuration, then the project and active job/capacity, and increments account/global reservations (E7:129-176,184-222,240-267). Replay currently occurs **before** the project lookup. A deletion gate placed only at the later lookup would be incomplete.
- Success stores result_document/result_metadata and acquires a cleanup claim (H4:260-318); executor immediately tries Storage removal and token-matched acknowledgement (`lib/transcription/executor.ts:237-260,551-587`). The job result survives ordinary media deletion. `supabase/README.md:476-480` explicitly cautions against clearing a validated result before its accepted move into a project; no general result-purge mechanism was found.
- First failure or lease timeout can retain audio for retry until min(job expiry, now + retry window); a second failure has no extra attempt. Retry claims are serialized by profile/job locks and require the object still present; retry suspends pending cleanup (H4:323-385; E7:351-423,555-599). Normal expiry handles abandoned reserved/uploading/queued jobs (R6:553-608). Cancelling reserved/uploading jobs delays cleanup until their upload deadline because signed upload capabilities cannot be revoked (H4:112-135). Completed/failed/queued jobs can also have previously issued capabilities: the proposed final purge must reason about all issued capabilities, not only current status.
- R6:623-659 clears the path and decrements global storage reservation once, only on a matching cleanup claim. E7:5-22 distinguishes release-once usage_reservation_released_at, usage_completion_recorded_at and storage_budget_released_at. Project or job cascade has no equivalent accounting transition.
- Durable cleanup is on the job: pending, attempts, stable error code, next attempt, operator flag, claim token/lease (SC:3-10,43-67). Due claims use SKIP LOCKED, bounded batches and expiring tokens (SC:131-170); failed attempts back off 60 seconds exponentially to one hour and flag operators on failure five, with no retry exhaustion (SC:203-244; `supabase/README.md:136-142`). Clearing a claim/path before Storage acknowledgement loses the recovery record.
- CR:237-238 schedules recovery every five minutes and cleanup hourly; CH:101-158 invokes the Edge endpoint using Vault URL/key and pg_net. E7:555-634 is the latest parameterless recovery body; it prunes reservation attempts older than one day and logs recovery. Schedule declarations do not prove that Cron, Vault or the deployed Edge function is healthy.
- `supabase/functions/cleanup-expired-media/index.ts:75-111` checks the cleanup secret, uses server-only credentials, expires 50 jobs then claims 50 objects for 300 seconds. `:116-149` removes via Storage API and marks success/failure. `cleanup.ts:37-99` retains retryability after deletion or state-update failure. `index.ts:153-185` writes run history and can return HTTP 200 with success:false on partial failure. History insert responses are not inspected; HTTP status alone is not an operational success signal. The worker acts on known job paths, not a general bucket orphan scan.

### 1.3 Delete surface, ACLs, saved edits and local source access

- Delete is visibly disabled, explained and aria-describedby-linked (`components/projects/ProjectCard.tsx:71-75`; tests at `ProjectCard.test.tsx:16-35,54-57`). Project route exports are list/create, rename, document GET/PUT and Duplicate; no DELETE handler/RPC exists (`app/api/projects/route.ts:51-52`; `app/api/projects/[projectId]/route.ts:31`; `app/api/projects/[projectId]/document/route.ts:37-38`; `app/api/projects/[projectId]/duplicate/route.ts:15-26`). Searches of app/api/projects, lib/projects and migrations found no cleanup-safe project delete implementation.
- A5:224-244 removes the project DELETE policy and grants service_role SELECT/INSERT/DELETE on projects, not UPDATE. C5 normalizes authenticated writes to RPCs; private definer helpers check auth.uid and owner independently (C5:53-108,114-124). Service-role raw deletes remain possible for fixtures/trusted operations: containment is not a guarantee against an unsafe privileged caller. The account-deactivation guide already says preserve rows because account cascade does not delete Storage (`supabase/README.md:247-257`).
- Current project status permits only draft/ready (A5:151); it is not a deletion state. List/load explicitly filter owner but have no deletion predicate (`lib/projects/projectServer.ts:9-10,36-49`; `projectPersistenceServer.ts:15-16,35-64`). Rename, Duplicate and both save interfaces do not recognize a deleting project (C5:79-96; DUP:60-82; E5:65-73,159-169,184-198). A frontend-only delete gate would not fence old tabs/direct RPC calls.
- Duplicate copies the locked saved document/schema/summary to a fresh draft/revision 1 and NULL fingerprint; it does not copy jobs or create a parent-child FK (DUP:55-88). Deleting either project must leave the other independent. Create/Duplicate count all owned rows under advisory key 5371, cap 100 (C5:62-68; DUP:61-81).
- Missing/foreign load is non-enumerating and server editor entry maps it to notFound (`projectPersistenceServer.ts:35-45`; `app/editor/page.tsx:23-39`). A save not-found halts the coordinator but currently publishes generic failed (`lib/projects/projectSaveCoordinator.ts:417-428`). The Copy/Download unsaved captions panel is rendered only for conflict (`components/editor/EditorClient.tsx:921`; `ProjectConflictPanel.tsx:19-59`), not for project disappearance. It protects caption text/SRT, not a complete restorable styled draft. This is a real UI gap for cross-device deletion.
- Source handles are stored under `v2:<account>:<project>` (`lib/media/sourceHandleStore.ts:188-195`); exact clear and account clear exist (`:79-100`). Recovery checks eligibility before touching handles (`lib/media/sourceReconnect.ts:59-71`). Successful sign-out clears that account's handles; failure/Stay retain accepted media and handles, session invalidation only fences (`:153-167`; `components/editor/useSourceReconnect.ts:30-35`). There is no dedicated project-deletion event/cleanup path. No separately persisted local identity store exists in the current reconnect implementation; server fingerprint and accepted in-memory identity are separate (`Test/evidence/phase5_stageE.md:342`; verified `sourceReconnect.ts:122-129,153-167`).

### 1.4 Alerts and verification assets

Searches of application/Edge/scripts found no operational email sender or ADMIN_ALERT_EMAILS consumer. Existing Auth reset/invite mail is not an ops-alert channel. Existing mechanisms are job cleanup_operator_alert, cleanup_run_history, Cron/pg_net history and owner-run queries; there is no delivered/deduplicated ops notification. A5 authority: `phase5_stageA.md:162-167,194-195`; baseline email/80%/overdue expectations: `Test/implementation_plan.md:692,698-719`.

Static migration coverage exists for cleanup claims/ACLs (`lib/security/storageCleanupMigration.test.ts:19-91`), release/retry/Storage boundaries (`executorLifecycleMigration.test.ts:38-153`) and final grant normalization (`phase5FoundationsMigration.test.ts:36-223`). Cleanup dependency tests cover retry/state rejection (`supabase/functions/cleanup-expired-media/cleanup.test.ts:14-104`). Existing read-only step6/step7 assets inspect accounting/cleanup anomalies; they are not deletion verification or execution evidence (`supabase/verification/step6_readonly.sql:38-48`; `step7_readonly.sql:91-104`).

E5:23-32 and `lib/security/phase5SourceIdentityMigration.test.ts:68-100` capture the owner-reported public-wrapper service_role default: permit it only in public; private authenticated helpers retain postgres+authenticated. New preflight/verification must carry that distinction rather than rediscover the live drift failure. Static hash/ACL checks cannot prove PL/pgSQL parses or executes.

## 2. Findings with severity and evidence

1. **HIGH - raw deletion loses the cleanup/accounting ledger.** Project -> job -> slot cascades do not remove objects or release counters (1.1-1.2). Browser access is contained; service-role/account deletion still needs a guard and operational procedure. No current orphan is asserted.
2. **HIGH - admission and capability races span SQL and Storage.** Replay before project lookup, retry job->project access, signed-token mint outside the reservation transaction, and non-revocable capabilities must all be fenced. A tombstone alone cannot prevent late upload after an early successful deletion (E7:134-176,371-391; reservation route:45-49; H4:125-128).
3. **HIGH - offline checks cannot establish the deletion safety invariant.** Real lock order, SQL parsing, Storage acknowledgement, capability lifetime/completing uploads, Cron and concurrent provider completion need owner-run runtime proof. Previous 5E body-hash checks do not supply it.
4. **MEDIUM - unavailable-project draft recovery is incomplete.** Generic failed hides the distinction and Copy/Download exists only for conflict; an open tab must never lose its draft or claim saved after deletion (1.3).
5. **MEDIUM - alerts are flags/history, not delivered alerts or orphan detection.** Batch 50/hour, repeated failures and unobserved history insertion can leave a backlog without notification. A healthy-scheduler 24h target is conditional, not guaranteed (1.2,1.4).
6. **MEDIUM - retention of terminal results/history is unbounded in repository code.** Attempt logs have a one-day prune, but there is no terminal job/result/history retention job. Removing results globally without an acceptance/retention decision could lose unapplied transcription (1.2).
7. **LOW - retention copy must describe only data that exists.** Local video has no cloud expiry; local placeholders and client downloads need no 72h expiry badge. Existing blanket media-retention wording needs a documented N/A decision, not new storage (1.1,1.4).

## 3. Proposed design for each goal

Everything below is a proposal requiring owner decisions and a later approved implementation allowlist. No SQL asset is authored here.

### 3.1 Compare deletion approaches and recommended state machine

| Option | Strength | Cost / failure boundary | Recommendation |
| --- | --- | --- | --- |
| Soft delete + seven-day Trash/Undo | Recovery from accidental delete | Retains caption/source data intentionally, requires restore/revision/cap behavior, still needs cleanup and old-tab fencing; cannot restore deleted temporary audio | Defer unless owner explicitly wants recoverable Trash. |
| Hard delete only after synchronous cleanup | Small visible model | Request timeout and DB/Storage non-atomicity; unrevocable uploads may outlive request; raw cascade can discard work | Reject a synchronous request as the safety boundary. |
| Hybrid: irreversible logical delete, durable tombstone, asynchronous verified purge | Stops editing immediately while retaining cleanup evidence across failures | Requires a small lifecycle, worker and receipt; physical deletion may be delayed | **Recommend**. No Trash/Undo; do not label a queued cleanup as physically purged. |

Use separate lifecycle columns, not the existing draft/ready status enum: deletion_requested_at, deleted_at (cleanup verified), purge_after (capability barrier). A separate private deletion record survives physical project removal and supports lost-ACK reconciliation for 30 days. Its unique key is owner/project; it stores only IDs, state, request revision/timestamps, bounded counters/stable failure code and completion time. No title, document, fingerprint, local path, cookie or token. No FK to projects that would cascade this record away. A profile deletion guard must prevent erasing unfinished cleanup; there is no new account-delete UI.

| State | Admission / transition and caller | Visible and retained data |
| --- | --- | --- |
| active | Existing state; owner may save/rename/Duplicate/transcribe | Current project/document, normal retry rules. |
| deleting / pending-cleanup | Owner's atomic expected-revision delete request; irrevocable after commit | Remove from active list; show small owned Deleting entry/status. Scrub document/schema to legacy empty sentinel, source summary to {}, fingerprint to NULL and title to a fixed Deleted project label. Retain owner/id/revision and job cleanup/accounting evidence. No Open/rename/save/Duplicate/new upload/retry/result application. |
| deleted | Trusted bounded worker verifies all jobs terminal, no pending claim/path, capacity released, usage resolved, all signed-upload barriers elapsed and post-barrier Storage reconciliation acknowledged | Content already scrubbed. Record cleanup completion; this can be transient within purge transaction, not a promise of Undo. |
| purged | Trusted transaction removes jobs/slots/project only after the invariant; marks receipt in same transaction | Only content-free private receipt (30d) and account/day aggregate usage remain. No project fingerprint. |
| cleanup-delayed (substate of deleting) | Worker errors, overdue capability uncertainty, lock timeout or ledger anomaly | Retain work and alert flag; never proceed by ignoring a failed cleanup. Owner retry triggers bounded work, not raw delete. |

The project row may remain beyond the normal target if cleanup fails; content is already logically erased, evidence is retained until safe completion. This is an application deletion policy, not a guarantee about provider backups/WAL. No restoration of documents, media, jobs or identity is offered. If Trash is selected instead, revise this contract before implementation; it cannot be silently layered on immediate scrubbing.

### 3.2 Atomic request, concurrency and purge invariant

Proposed request helper `project_private.delete_owned_project(uuid,integer)`, public invoker of the same signature, and owned receipt lookup helper/wrapper `project_deletion_status(uuid)`. Request takes project ID and expected edit revision only; no owner, paths, job IDs, counters or document from the client. Private helpers independently reject NULL auth.uid and scope **every** data operation by that owner. Ownership is decided before revision diagnostics. Missing/foreign/malformed ID yields the same generic 404. A known own deletion receipt makes repeating the operation after lost ACK safe; do not claim that any arbitrary missing ID was deleted. Receipt expiry returns generic 404 without resurrecting a project.

Request transaction: acquire the existing owner advisory key 5371, profile lock and existing reservation serialization as required by the reviewed lock graph, then owned project/jobs in a deterministic order. Compare expected revision before the first transition; reject stale revision/overflow with 409 and no mutation. Persist receipt and lifecycle, increment revision once, scrub project content and **all** job result_document/result_metadata, disable retry and fence jobs. Release reserved usage once via existing release markers; keep completed usage totals unchanged. Cancel active jobs durably, null lease ownership/expiry, release execution slots via existing terminal transition. Do not call Storage/network inside the SQL transaction. Repeated accepted delete is idempotent, not another revision increment or usage release.

The implementation must revise **all** bypasses together: direct table read RLS, list/load/access checks, rename, Duplicate, legacy save and v2 save, reserve including its early idempotent replay, claim/finalize/retry, result/status access and signed-token issuance. Keep authenticated direct INSERT/UPDATE/DELETE revoked. An old tab/direct RPC cannot write into a scrubbed tombstone. Completed results become unavailable as part of the explicit project deletion, not as a reconnect side effect. No unrelated job for the account is cancelled.

Lock review is a blocking Part 2A prerequisite: existing reserve uses profile -> existing job -> config -> project -> active job -> usage/capacity; retry uses profile -> job -> project; workers commonly start at job (1.2). Do not add a job-write trigger that locks projects in the reverse order, or a purge path that holds jobs then waits for a profile held by reservation. Reuse common owner serialization for owner mutation paths; review every changed worker path and draw its lock graph. Background cleanup/terminal transitions must not acquire a project/profile lock while holding a job unless all competing paths are revised consistently. Use bounded lock timeouts, SKIP LOCKED work claims and deterministic job ID order; retry a whole transaction, never partial ledger changes. Offline mocks do not prove deadlock freedom.

Preserve existing cleanup claims where work is in flight, or invalidate/reissue them atomically with a documented token transition; never clear a pending path. Deletion ends intentional failed-audio retry retention, but **never shortens the upload-capability barrier**. For every issued upload token, persist/use a conservative latest expiry plus completion safety margin, including tokens minted concurrently with deletion and tokens issued before a job became queued/completed/failed. Recheck deletion eligibility before minting; a recheck alone is not atomic with minting, so the persisted barrier still has to cover the race. Recommended initial safety margin: five minutes beyond the later of stored upload deadline and proven latest capability expiry. This is proposed, not a measured guarantee about in-flight Storage completion.

Trusted worker reuses known-path Storage API cleanup. Before purging it performs a final post-barrier object check/removal and durable acknowledgement; a prior early removal/marker does not by itself prove a capability could not recreate an object. If provider behavior permits uploads to complete beyond this bound, keep Delete disabled until owner-run tests establish a safe bound or a different durable reconciliation design. Never delete provider storage.objects rows directly. Block raw project DELETE with a new invariant trigger, including cascades initiated through profile/auth removal; do not rely on service_role's UI discipline. Block deleting a job with unresolved cleanup/release evidence as well. The worker's intended purge must satisfy the same guard, not bypass it with a caller-set flag.

Purge invariant: every related job terminal; no execution slot/live accepted lease; no retry; no audio_path/cleanup_pending/current cleanup claim; storage_budget_released_at present for every positive reservation; usage reservation released and completed totals preserved; every upload barrier elapsed and post-barrier reconciliation recorded. If legacy rows cannot satisfy this, quarantine/report them; no synthetic release timestamp to force success. The exact proof fields belong in the later migration design. Physical jobs/project removal and private receipt transition are atomic. Removal is by verified IDs, never a client-supplied Storage prefix.

| Race / failure | Required result |
| --- | --- |
| DB request commits, Storage fails | Return accepted/deleting; retain path/claim/retry state and reserved storage bytes. Never undo the logical delete or falsely say purged. |
| Storage succeeds, acknowledgement fails / worker dies | Retry with token/lease rules; an absent object can be acknowledged idempotently. No double decrement. Final barrier still applies. |
| Lost request response / double click / two tabs | Query receipt or repeat delete; one transition and release. Different user's receipt remains indistinguishable from absence. |
| Save races with delete | Serialize on owned row: save wins then stale delete gets 409, or delete wins then save gets generic not found. No document resurrection. |
| Reserved/uploading / token in flight | End admission, preserve conservative capability deadline and storage reservation; late upload must be reconciled after barrier. |
| Provider is running | Durable cancelled state fences late completion; remote execution may finish and incur provider work, but cannot persist/apply a result or re-reserve usage. |
| Claim/complete/retry races with delete | One locked transition wins; delete catches completed results too; retry cannot clear cleanup or admit work after deletion. |
| Project was Duplicated | No relationship: surviving copy keeps its own saved captions/summary, no copied jobs/handle/fingerprint. |
| Last project deleted / cap reached | Empty dashboard with New project; no redirect loop. Preserve current cap counting all extant rows until purge, explicitly including tombstones; no quota bypass through create/delete churn. |

### 3.3 Proposed retention policy

These are concrete recommended defaults, not existing timers or owner-approved data erasure. Retention pruning must never remove unresolved cleanup/accounting evidence.

| Data | Current / proposed default | Configurable vs fixed and rationale |
| --- | --- | --- |
| Active saved caption document/title/summary/fingerprint | Retain until explicit project deletion; delete request scrubs them, no seven-day Trash | Fixed MVP semantics; changing to recoverable Trash requires owner approval. Media expiry never deletes captions. |
| Accepted deletion tombstone and job cleanup evidence | Until cleanup invariant passes; alert at two hours delayed, critical at 24h | No unsafe TTL. Timers are ops thresholds, not automatic permission to erase evidence. |
| Temporary audio, normal projects | Keep current immediate successful cleanup, first-failure two-hour retry window, abandoned 23h + hourly cleanup target; cancellation/upload barrier exceptions preserved | Existing server config, validated bounds unchanged; no claim of strict 24h during outage/backlog. Delete ends retry, not capability safety. |
| Terminal job results for nondeleted projects | Propose 30 days after terminal state; warn/document recovery horizon; never prune active/retryable/pending-cleanup jobs | Configurable operator retention. Earlier accepted-result protection requires explicit owner decision before introducing a TTL; no silent purge now. Saved project document survives. |
| Jobs of explicitly deleted projects | Remove with verified physical purge, including results already scrubbed at request | Fixed deletion semantics; no duplicate captions retained in a job archive. |
| Deletion receipt | 30 days after purge, identifiers and safe outcome only | Configurable 7-90 days; supports reconciliation and ops, no content. Then forget it. |
| user_usage_daily | Propose 90 days for past dates; preserve current day and all dates referenced by unresolved job accounting | Configurable minimum consistent with unresolved evidence; not a refund or reset. Keep user/date counts/bytes, no project/source reference. On an eventual separately designed account-erasure flow, de-identify retained aggregate operational totals and remove direct user linkage only after reconciliation. Current auth cascade does not implement that policy. |
| Reservation attempts | Existing prune older than one day; unchanged | Fixed current recovery behavior (E7:565-566), preserve rate window. |
| cleanup_run_history / bounded safe error logs / resolved ops episodes | Propose 30 days; unresolved episodes retained until resolved plus 30d | Configurable; no raw exceptions/paths/content/secrets in new records. External provider log retention is owner/provider policy, unverified here. |
| Local source video, exports, thumbnails | No source-video bytes/cloud exports/retained thumbnail introduced; local originals/downloads are user-managed | Fixed scope. No remote deletion or expiry promise for files on a device. |
| Local handle, in-memory identity/URL; server fingerprint | Initiating browser clears project-scoped handle and releases media after acknowledged deletion; other clients on confirmed own deletion; server fingerprint scrubbed at request and absent after purge | No cross-device IndexedDB erasure guarantee. Preserve sign-out failure/session-invalid semantics (3.5). |

The existing 23h + hourly target assumes timely scheduling and enough throughput; 50 objects per run cannot establish an arbitrary-backlog SLO. Track oldest due age/batch saturation and size capacity before claiming a maximum. No change to limits, credits or billing.

### 3.4 Smallest useful alerts and operational controls

Recommend an owner-run, SELECT-only **ops report**, not an in-app admin console or a new alert provider in Part 2. Owner is the initial recipient/responsible operator; designate a backup before release. Include counts/oldest ages and stable categories, not captions, filenames, raw object paths or exception text. Reuse job flags and run history; add content-free deletion/ops episode state only where needed for durable transitions/deduplication. Never expose the global report to browser roles or a public API.

| Condition | Proposed threshold / recovery | Minimal action and cost |
| --- | --- | --- |
| Cleanup failure | Existing five-failure flag; immediate run failure indicator | Owner checks retry history, Storage reachability and oldest pending age; no new email. Indexed due-job scan. |
| Orphan / overdue audio | Object has no durable known job, or age >24h; compare provider metadata with jobs and upload barriers | Read-only operator reconciliation, report counts and keep uncertainty; no broad bucket-prefix deletion. Bounded/ paginated Storage listing only in a separately authorized worker step, or owner catalog query; more I/O than job-index scans. |
| Stuck deleting / purge backlog | >2h warning, >24h critical; oldest due growing / full batches on successive runs | Owner checks capability barrier vs actual failure. No hard timeout that drops work. |
| Stuck jobs | Lease expired for >10m; upload deadline exceeded without recovery | Inspect recovery schedule/results, not a new provider retry policy. |
| Cleanup heartbeat | No successful hourly run for >2h, accounting for partial failures and failed history writes | Compare scheduler and worker evidence; HTTP 200 alone is insufficient. |
| Capacity / accounting | >=80% of configured storage budget; recover <70%; impossible negative/unreleased/ledger-vs-object discrepancies critical | Report reserved bytes and physical object bytes separately. One episode per condition/scope; no counter rewrite from a dashboard query. |

Manual checked-query cost: operator time (recommend daily and during rollout/incidents), read scans and existing logging; no new paid service/email cost. Hourly automated evaluation could reuse the cleanup invocation plus bounded service-only SQL functions in 2C. That creates status/history, **not delivered notifications**. An episode key, opened/resolved timestamps and highest severity can deduplicate durable flags; resolved conditions re-arm only after recovery. Delivered-alert outbox/provider/recipients are not designed as a ready-to-send path here because no existing mechanism exists.

**Scope conflict:** A5's 5F brief and `Test/implementation_plan.md:692,704,719` require delivered/deduplicated email. This brief disallows a new sender in Part 2 absent existing infrastructure. Recommend explicitly deferring delivery to a separately approved ops part and keeping it an unmet release gate; checked queries cannot be relabeled delivered alerts. Do not remove that acceptance requirement or claim Stage 5F fully closed with flags only.

### 3.5 API, ACL, UI and local cleanup

Proposed HTTP: `DELETE /api/projects/[projectId]` with bounded JSON `{expectedRevision}` -> 202 `{state:"deleting"}` (or completed receipt); `GET /api/projects/[projectId]/deletion` -> own safe state for reconciliation. Reuse verified-user/session client composition, never service-role ownership by client-supplied user ID. Validate UUID, positive bounded revision, exact field allowlist, duplicates/escaped duplicates and <=4KiB body. No title input. Uniform missing/foreign/deleted document 404, stale owned revision 409, malformed payload 400, backend uncertainty 503; no SQL/provider details or content in errors/logs. Receipt status reveals only a caller's own record. No-store/private and CDN no-store on success, error and auth denial, as existing `lib/projects/projectHttp.ts:5-23,43-91,94-131` does. Use its established Origin/Sec-Fetch-Site logic for mutations, not GET side effects or auth redirects as CSRF protection; test Host handling at deployed proxy boundary in 5G.

ACL plan: exact full-signature revoke PUBLIC/anon/authenticated before narrowly granting the two owner helper/wrapper pairs to authenticated; private schema USAGE remains, no private-table grants, no new exposed schemas or default privilege edits. Both helpers SECURITY DEFINER postgres-owned, empty search_path, fully qualified names, independent auth.uid/owner checks; public wrappers SECURITY INVOKER/empty path. Permit existing/default service_role EXECUTE only on public owner wrappers in preflight/verification; private owner helpers only postgres+authenticated. Separate cleanup/purge/ops functions are trusted worker functions, explicitly service_role-only as needed, not authenticated-callable owner helpers. No broad ALL FUNCTIONS grant. Worker-only private functions, if chosen, are a separately enumerated exception in the merged ACL verification, not accidental grants to owner helpers.

RLS excludes deleting projects from ordinary owner SELECT and safe job/result reads; service workers retain their existing trusted visibility. Private receipt RPC supplies deletion state without widening table grants. Add invariant guards rather than direct service-role UPDATE on projects. Preserve create/Duplicate cap and serialization; do not add a billing quota. Repeated request/status are bounded; pending UI and per-project idempotence reduce accidental abuse. Rate protection for deliberate create/delete churn and polling (recommend 5s foreground polling with backoff/stop while hidden) needs owner/runtime sizing; no unbounded owner job scan in a single request.

Dashboard confirmation: **Delete project?** Text: **Delete this project's saved captions and source details? This cannot be undone. Any running transcription will be cancelled. Your local video file will not be deleted.** Buttons **Delete project** / **Keep project**, initial focus Keep, Escape=Keep, focus return to opener. Pending disables repeat submission; accessible Deleting status; after acknowledgement replace card with minimal deleting status or remove it from active list with a status link. On revision conflict retain dialog, explain changed project and require refresh/reconfirmation; never auto-retry a newer revision. Uncertain network result reconciles receipt before claiming failure/success. Failed cleanup says deletion is pending and offers status refresh, not a destructive second delete. Last project leads to existing empty state. No Undo under recommended policy. Keep disabled Delete until server/worker/guard runtime acceptance prerequisites pass; authoring a button is not permission to enable it on unverified hosting.

Open editor: confirmed project-not-found freezes autosave/transcription/reconnect mutations without replacing local document/history. Show **This project is no longer available. Your local edits are not saved.** Offer Copy draft, Download unsaved captions and Back to projects, preserving unsaved-leave protection. Copy draft should serialize a complete bounded current document for recovery (plain caption copy alone loses styles); explain SRT is captions/timing only. No auto-create/Duplicate of a deleted project. Backend 503/offline is not proof of deletion; retain handles and retry/reconcile. Immediate cross-device detection is not promised; revalidate on focus/online and at mutation/periodic status boundaries, treating broadcasts only as hints.

Local deletion cleanup is project-specific: after acknowledged own delete, fence candidate generations and pending handle saves **before** clearing exactly sourceHandleKey(account,project), release accepted File/object URL and transient identity; guard late handle-write completions against resurrection. A same-origin account/project notification asks other tabs to revalidate; confirmed own tombstone/not-found then clears that project's access. If an authenticated 404 cannot distinguish foreign/missing, only clear the currently loaded, previously verified own project's exact scoped key, never a bare project key or another account's key. Legacy unscoped keys remain under their deliberate Forget flow; do not claim global erasure. Other devices clean up only when they observe the deletion. Sign-out start/failure/Stay and session invalidation remain as approved in 5E: fencing is not confirmed successful sign-out and does not erase all account handles. Local delete cleanup requires an explicit project-deletion outcome, not merely a 401. Reuse a dedicated lifecycle rather than overloading signOutSuccess.

### 3.6 Data model and migration scope

Propose one forward migration for deletion foundation and any separately reviewed worker/retention migration in 2C; do not edit historical migrations or invent a timestamp here. Add nullable lifecycle/barrier fields and a private deletion-record table, exact new helper/wrapper functions, partial due indexes and invariant triggers. Lifecycle CHECKs must allow existing rows unchanged and validate all timestamp/state combinations explicitly. Keep status draft/ready and the current document sentinel/schema rules; scrubbing must clear schema version with the document. Add owner/project receipt uniqueness, safe enum/error bounds and due indexes; no content-bearing archive. RLS remains enabled, browser grants denied on private tables/sequences, no exposed-schema expansion.

This is **not entirely additive in behavior**: schema additions are additive/legacy-safe, but replacing existing RPC bodies, tightening SELECT policies and guarding cascades changes behavior and requires migration/consumer tests. Refresh merged body hashes for every deliberately changed function, accept only reviewed old/new rerun bodies, preserve unrelated functions, use full signatures and carry public-only service_role allowance. New guards must be compatible with legitimate completed fixture cleanup; change live fixtures only under a separately approved allowlist. Terminal/history pruning requires explicit safe retention and service-only functions, not browser DELETE grants. An arbitrary new FK/ON DELETE SET NULL does not solve Storage acknowledgement or preserve release-once evidence by itself.

## 4. Test plan and visual candidates (author later; none created)

### Offline tests to add/extend

- Migration contracts: exact schema/nullable legacy shape, no raw cleanup-row loss, invariant triggers for project/job/account cascades, worker/owner signature separation, complete ten existing E5 signatures plus reviewed new pairs, no unexpected private executors/table/column/sequence grants, body hashes old/new rerun behavior, empty search_path and schema exposure. Explicit PUBLIC/anon rejection and public-only service_role exception truth table. Parse document sentinel/schema clearing and every bypass's deletion predicate, including early reservation replay. No CASE nested in IF conditions; static checks are still not runtime SQL proof.
- Request/receipt DAL and routes: verified own success, malformed/foreign/missing identical 404, ownership before revision, NULL auth.uid at helper level, stale/overflow no mutation, exact body/stream bounds/duplicates, origin and fetch metadata matrix, private/no-store for every outcome, no content/paths/raw SQL in errors, repeated lost ACK after purge, receipt expiry and out-of-account probing. Only minimal success state returned.
- Lifecycle model: zero jobs, every active/terminal job state, already-clean jobs, all release markers once; injected Storage remove/mark failures, absent objects, expired/replaced claims, crash recovery and batch continuation. Late capability upload after early cleanup and after cancellation/completion; final barrier reconciliation required. Guard purging unresolved work and legacy anomalies. Preserve completed usage and independent Duplicate. Runtime SQL versions of these remain mandatory.
- Editor/coordinator: delete-vs-save and lost ACK; dedicated not-found recovery vs offline/503; document/history retained; Copy draft round-trip plus SRT; no post-fence PUT/provider start/result application; sign-out failure tests unchanged; account/project-specific local clear, delayed handle write, delete event spoofing/hints, other-account/legacy handle untouched, uncertain session no account erase.
- Dashboard/dialog: keyboard/focus/Stay/Escape, single pending request, stale revision reconfirm, deleting/failed cleanup status, last-project empty state, cap semantics and list-response races; preserve Rename/Duplicate coverage.
- Ops/retention: 80/70 hysteresis and re-arm, five-failure flag, oldest-age/heartbeat, 200 partial-failure handling, orphan vs valid in-flight object, bounded pagination, raw diagnostic redaction and history-write errors. Fake clocks across UTC days; preserve active/retry/pending jobs and unreconciled usage while pruning only eligible old data. No test sends real alerts.

Mocked Playwright: extend `tests/projects.spec.ts`, `tests/project-persistence-2b2.spec.ts` and `tests/source-reconnect.spec.ts` using existing local auth/project fixtures and stub, add deterministic injected delete/status/late-ACK cases and multi-tab ownership context. No browser is run now. Existing production-CSP visual conventions are `tests/projects-visual.spec.ts:7-23` (1440x900 and 390x844, light/dark), `project-persistence-visual.spec.ts` (save states), `playwright.production.config.ts:4-24` and `package.json:10-23`. Later tests must use stable clocks/fonts, no focus/hover, wait for ready state, no new tolerance and no broad snapshot update.

Expected **new** candidate filenames (exact Cartesian expansion; 8 states x 4 variants = 32 PNGs, not generated here):

- `projects-delete-confirm-{light,dark}-{desktop,mobile}-production-csp-win32.png`
- `projects-deleting-{light,dark}-{desktop,mobile}-production-csp-win32.png`
- `projects-delete-error-{light,dark}-{desktop,mobile}-production-csp-win32.png`
- `projects-delete-conflict-{light,dark}-{desktop,mobile}-production-csp-win32.png`
- `projects-cleanup-delayed-{light,dark}-{desktop,mobile}-production-csp-win32.png`
- `persistence-project-unavailable-{light,dark}-{desktop,mobile}-production-csp-win32.png`
- `persistence-project-unavailable-unsaved-{light,dark}-{desktop,mobile}-production-csp-win32.png`
- `persistence-copy-draft-error-{light,dark}-{desktop,mobile}-production-csp-win32.png`

Projects names belong to `tests/projects-visual.spec.ts-snapshots/`; persistence names to `tests/project-persistence-visual.spec.ts-snapshots/`. Candidate storage/review is separate from approved tracked baselines. No Undo candidate unless owner chooses Trash. Existing populated/error/dialog backgrounds may differ when Delete is enabled; list actual affected names after a later report-only run, seek specific approval before promotion. Existing source/persistence/editor baselines are not blanket-authorized for regeneration. Owner keyboard/mobile/light/dark visual review remains separate from numerical pass.

## 5. What offline tests cannot prove - carry to Stage 5G

Local PostgreSQL is unavailable in the agent environment (brief premise). No SQL runtime proof is possible here. Mocked routes, fake handles, SQL text tests and simulated Storage cannot prove syntax, trigger behavior, lock order, RLS/ACL effectiveness, atomicity under concurrent transactions, real provider cancellation, capability expiration/late completion, scheduler capacity or delivered alert behavior.

Plan owner-run assets later, not SQL executed/authored now: `supabase/verification/phase5_stage_f_readonly.sql` for merged signatures/body hashes/owners/security/search paths/ACLs (including public-only service_role), private exposure/grants, RLS and effective column access, FK/guard definitions, indexes/constraints, deletion counts/ages, pending object paths as **counts**, release-marker/counter anomalies, Cron/pg_net/Edge outcomes and safe orphan/overdue inventory. Do not output caption documents, fingerprints, tokens or secret Vault values. A report must combine functions_pass with unexpected executor arrays and all other checks; one pass flag is not sufficient.

Separately authorized live-console matrix: two fixture owners plus anon; create/transcribe/save/duplicate/delete through real owner APIs, direct RPC, forbidden raw table writes and trusted guarded cleanup; wrong-owner/missing equivalence and unchanged victim; repeated request and receipt after purge; all active states; reserved/queued/completed tokens uploading late; lost ACK, forced Storage/mark failure and recovery; concurrent save/delete/reserve/replay/retry/complete/purge; correct usage and capacity release once; object absence after capability barrier and repeated cleanup; interrupted worker and real Cron bounded completion. Use fixture-only objects, reviewed setup/cleanup and owner console evidence; the report itself authorizes none of it. Confirm default EXECUTE ACLs and no newly exposed private schema on real hosting.

Stage 5G also retains the already required browser/session races and four-account/fifth-waiting/last-slot/timeout/killed-worker/provider declaration bypass matrix (`phase5_stageA.md:195`), actual cross-tab deletion/session invalidation, native IndexedDB handles/permissions and Vercel cookie delivery. Prove captions on surviving projects outlive media expiry; no source bytes/cloud export artifacts retained. Provider backups/external log deletion need policy evidence beyond app rows. Delivered email remains NOT IMPLEMENTED/NOT PROVEN until separately approved; a checked query is not an email acceptance pass. No production-closeout claim is made.

## 6. Proposed Part 2 split, allowlists and size

These are proposed allowlists, not permission to edit them now. Before each part, confirm exact migration-generated names, final changed files and reviewed lock graph. Evidence additions belong only to this report. Estimates count source/tests/docs, exclude image counts, and can grow only by explicit approval.

### 2A - atomic deletion foundation, admission gates and verification

Approximately 28-36 files / 1,200-1,900 added or changed lines; one new migration, not applied by agent. New `lib/projects/projectDeletion.ts`, `.test.ts`, `projectDeletionServer.ts`, `.test.ts`; new `app/api/projects/[projectId]/deletion/route.ts` and `.test.ts`; extend existing `[projectId]/route.ts` and `.test.ts` for DELETE. New `lib/security/phase5ProjectDeletionMigration.test.ts`, one generated `supabase/migrations/<timestamp>_phase5_stage_f_project_deletion.sql`, new `supabase/verification/phase5_stage_f_readonly.sql`.

Existing candidates: `lib/projects/projectServer.ts`/test, `projectPersistenceServer.ts`/test, `projectAccessServer.ts`/test, `projectHttp.ts`/test, `projectState.ts`/test only as needed for lifecycle-safe DTOs; `app/api/transcription/reservations/route.ts`/test for token-mint fencing, `lib/transcription/reservation.ts`/test and job/executor adapter tests where required by contract. Existing live suites only audited, not run or edited by default. SQL changes to legacy save/rename/Duplicate/reserve/retry/claim/cleanup are replacements in the new migration, never historical edits. A final concrete allowlist must enumerate every changed adapter; stop for owner approval if one beyond it is needed. Include Test/evidence/phase5_stageF.md. Do not enable dashboard Delete in this part.

### 2B - dashboard/editor UI, local deletion cleanup and mocked specs

Approximately 25-33 files / 900-1,500 lines, plus 32 new visual candidates; no additional migration. `lib/projects/projectClient.ts`/test; `projectSaveCoordinator.ts`/test, `projectPersistenceClient.ts`/test for typed unavailable outcome; `components/projects/ProjectCard.tsx`/test, `ProjectDialogs.tsx`/test, `ProjectsDashboard.tsx`/test; `components/editor/EditorClient.tsx` and existing persistence tests, `useProjectPersistence.ts`/test, `ProjectSaveStatus.tsx`/test, `ProjectConflictPanel.tsx`/test or a new dedicated unavailable recovery component/test; `lib/media/sourceReconnect.ts`/test and `components/editor/useSourceReconnect.ts`/test for dedicated deletion fencing/late-write handling, not auth changes.

`tests/projects.spec.ts`, `tests/project-persistence-2b2.spec.ts`, `tests/source-reconnect.spec.ts`, corresponding support fixtures and `tests/support/supabase-auth-stub.mjs` for new mocked owner deletion handlers only; `tests/projects-visual.spec.ts`, `tests/project-persistence-visual.spec.ts`, scoped append-only `app/styles.css`, `supabase/README.md`, this evidence. Existing PNGs/config not automatically allowed; separate approved candidate promotion. No new Auth sign-out adapter changes, renderer/document format changes or broad editor refactor. Enable Delete only after 2C and the owner-run safety gate, not just after mocked UI tests.

### 2C - cleanup/purge, retention evaluation and read-only ops

Approximately 8-14 files / 700-1,200 lines, one additional migration if bounded purge/retention/ops functions or scheduling are introduced. `supabase/functions/cleanup-expired-media/index.ts`, `cleanup.ts`, `cleanup.test.ts`; proposed new `projectDeletionCleanup.ts`/`.test.ts` in that directory if separation helps; new generated worker/retention migration; new `lib/security/phase5RetentionMigration.test.ts`; extend the new 5F read-only verification; `supabase/README.md` and this evidence. Use the existing hourly infrastructure, no new externally deployed service or alert delivery. Explicitly address worker history-write failure/partial-success reporting and final post-capability reconciliation. Job/runtime adapters may need scoped extensions after 2A contract review, not implicit permission.

Recommended dependency order: approve design -> 2A foundation -> 2C worker and owner-run SQL/Storage safety proof -> 2B UI enablement. UI authoring can occur before runtime verification but Delete stays gated. If delivered notifications are desired, create a separately scoped 2D provider/outbox/recipient decision with its own permission; it is not part of the above Part 2 sender work. All migration applications, live console checks and deployment remain owner-authorized steps.

## 7. Owner decisions - recommended answers

1. **Irreversible hybrid or recoverable Trash?** Recommend irreversible hybrid, no Undo, immediate content scrub and durable minimal cleanup tombstone. It minimizes retained caption content and avoids adding restore UX. Choose Trash explicitly before implementation if recovery is required.
2. **Active jobs and capability barrier?** Recommend cancel only this project's jobs, end retry, block all new work and retain reservations/evidence through a proven upload expiry/completion barrier plus post-barrier cleanup. Initial proposed margin five minutes; owner-run provider test must establish adequacy. Disable Delete until proven.
3. **Retention defaults and unapplied results?** Recommend 30d terminal results/history/receipts, 90d past usage aggregates, existing one-day attempts and 23h/two-hour/capability audio policy, never TTL-delete unresolved work. Approve result expiry explicitly because earlier guidance protects unapplied results; active saved projects never expire through media policy.
4. **Alerts scope and responsible operator?** Recommend checked owner/backup ops report now, 80% budget / recover below 70%, five failures, 2h/24h deletion/heartbeat thresholds; no new sender in Part 2. Explicitly defer delivered email to separate approval and retain it as a release gate; name the owner/backup rather than invent recipients.
5. **Local handles and other devices?** Recommend exact account/project clear after confirmed own deletion, fence late writes, release accepted media; clear other-device entries only when deletion is observed. Never erase the local file, other accounts, or all handles on a 401/failed sign-out.
6. **Cap and delete abuse?** Recommend preserve the existing 100 extant-row cap, counting tombstones until purge; bounded delete/status polling and no new quota/billing policy. If long cleanup blocks legitimate creation, address operational backlog first rather than silently changing cap semantics.
7. **Account deletion and retention scope?** Recommend no account-delete feature; add invariant guards that reject unsafe project/job cascades from privileged account removal. Existing ban/disable procedure remains. Any de-identification/account erasure requires a separately reviewed workflow after cleanup.
8. **Rollout order and cloud retention?** Recommend 2A -> 2C -> owner runtime proof -> enable 2B; cloud source storage, retained thumbnails/exports and their 72h badges remain out of scope/N/A. Keep genuine 5G/Cron/alert proof open, not waived by offline tests.

## 8. Risks, conflicts and audit checks

**HIGH:** lost object/ledger evidence through cascade; late signed upload recreating an object after early cleanup; lock-order deadlock or partial ledger release; old tab/RPC resurrecting scrubbed content; treating absent SQL runtime as a passed migration. Mitigations are proposed guards/gates/tests, not implemented guarantees.

**MEDIUM:** unbounded cleanup backlog; false deleted vs unavailable/network diagnosis; lost unsaved styled draft; unapplied job-result TTL; partial history failure; cross-device local data retained until observation; stale public/private ACL assumptions. **LOW:** focus/mobile state layout, excessive status polling and misleading expiry copy.

Conflicts/deviations requiring explicit decisions, rather than silently resolved:

- 5A calls for delivered alerts; current brief permits no new sender. Recommendation defers delivery with an open acceptance gate (3.4, decision 4).
- Original immediate-on-failure audio wording conflicts with the implemented first-failure retry retention and signed-capability exception. Preserve normal retry; explicit Delete ends retry but not capability protection (1.2,3.2).
- Proposed irreversible immediate scrub differs from seven-day Trash; no Undo can be promised. It also explicitly clears a deleted project's unapplied job results, unlike the protection for surviving projects; confirmation must name saved captions, and owner decision 3 governs unrelated result TTL.
- Existing auth/profile cascade and trusted fixture raw deletes may be rejected by new guards. Do not weaken the guard to make old live fixtures pass; owner must approve safe fixture cleanup before executing them. No profile/account-delete feature is inferred.
- New deletion fencing deliberately changes existing RPC bodies/hash allowlists/SELECT policies in a forward migration; 5E's untouched body hashes remain historical evidence, not values to preserve for intentionally revised functions.
- Immediate cross-device local erasure and remote provider cancellation are not possible promises from this application. Server fingerprints are erased on explicit deletion, whereas 5E sign-out preserves saved project identity; those are distinct user actions. No reconnect side effect becomes an accounting mutation.

Audit checks: only this report was created/edited by this task. Existing fifteen pending paths are preserved byte-for-byte and remain unstaged; they are excluded from this commit. Citation ranges were checked from current files; git diff --check and evidence-only staged diff/commit checks are required before the docs commit. No code/test/migration/snapshot/config change was made by this audit. No Part 2 implementation or image regeneration was performed.

NOT RUN: typecheck, lint, Vitest/guards, mocked or live Playwright, servers/browsers, screenshot generation/promotion, SQL of any kind (including read-only catalog queries), Supabase CLI, live database/Auth/Storage/provider calls, email/alerts, migration generation/application, deployment and push. These are intentional docs-only limits, not passing checks. The pending rename's earlier results are not rerun or repurposed as 5F evidence.


## Stage 5F Part F1 - deletion database foundation (NOT APPLIED)

2026-10-29, Asia/Colombo. Starting HEAD `3fc242d`; initial `git status --short` empty. The Change video rename and its twelve baselines are committed and unchanged. AGENTS.md and CLAUDE.md re-read. Owner accepts Part 1 decisions 1-8 with explicit amendments: irreversible Delete/no Trash/Undo; UI stays disabled; **retention pruning is excluded from ALL of 5F**, and usage aggregates have a documented default of **12 months**, replacing the proposed 90 days. Other documented defaults remain 30 days for terminal results/history/receipts, existing temporary-audio windows and existing one-day reservation-attempt history. These are policy defaults only: no new pruning function, schedule or policy enforces them. Explicit project deletion still scrubs that project's results and eventually removes its jobs. Earlier report sections above are unchanged, including their historical observations and proposals.

### Approved allowlist and actual scope

Exactly four files: new `supabase/migrations/20261029035714_phase5_stage_f_project_deletion.sql`, new `supabase/verification/phase5_stage_f_readonly.sql`, new `lib/security/phase5ProjectDeletionMigration.test.ts`, and this append-only evidence section. No routes, server TypeScript, worker TypeScript, UI, config, PNG, historical migration/verification/evidence section, guard or allowlist changed. Three commits: migration; verification+test; evidence. No push.

The local CLI was used ONLY for `migration new --help` and filename creation, never against a project or to execute SQL. It touched tracked `supabase/.temp/cli-latest`; `git restore -- supabase/.temp/cli-latest` restored it immediately and a scoped status check showed no remaining temp changes. Local `postgres`/`psql` commands were not found on PATH; **no local PostgreSQL is available for this task and no SQL was executed**. No env file was manually opened/read/printed.

### Final contracts, state and privileges

New function signatures (full argument identities):

- `project_private.deletion_gate()`: SECURITY DEFINER; postgres only.
- `project_private.deletion_statement_gate()`: SECURITY DEFINER; postgres only.
- `project_private.deletion_capability_margin_seconds()`: SECURITY INVOKER; postgres only.
- `project_private.delete_owned_project(uuid,integer)`: SECURITY DEFINER; authenticated.
- `public.delete_owned_project(uuid,integer)`: SECURITY INVOKER; authenticated.
- `project_private.project_deletion_status(uuid)`: SECURITY DEFINER; authenticated.
- `public.project_deletion_status(uuid)`: SECURITY INVOKER; authenticated.
- `project_private.purge_deleted_projects(uuid[],timestamp with time zone,integer)`: SECURITY DEFINER; postgres only.
- `public.purge_deleted_projects(uuid[],timestamp with time zone,integer)`: SECURITY DEFINER; service_role.
- `project_private.project_deletion_ops()`: SECURITY DEFINER; postgres only.
- `public.project_deletion_ops()`: SECURITY DEFINER; service_role.
- `project_private.guard_project_deletion()`: SECURITY DEFINER; postgres only.
- `project_private.guard_job_deletion()`: SECURITY DEFINER; postgres only.
- `project_private.guard_account_deletion()`: SECURITY DEFINER; postgres only.

Existing twenty-one replaced functions preserve their signatures and ACLs; the five existing public owner invoker wrappers are unchanged and also checked. The preflight/final checks and verification cover **40** exact function contracts. Public owner wrappers remain invokers and authenticated helpers independently check auth.uid/owner on every data mutation. Trusted purge/ops wrappers are public **definers** delegating to postgres-only private implementations; this supplies service-role RPC entrypoints without any service_role EXECUTE or table grant in project_private. Owner helper/wrapper pairs get only the specific authenticated EXECUTE grants after explicit PUBLIC/anon/authenticated/service-role revokes. Private schema USAGE remains the existing authenticated grant; no exposed-schema or default-privilege change. Existing trusted public job definers retain their service-role ACLs. Supabase's default service_role EXECUTE is accepted on known public functions only, never on private functions; PUBLIC/anon/unknown executors and grant options are rejected. All functions use empty search_path; mutation entrypoints have a five-second lock_timeout. The private ledger has RLS, no browser/service table or column grants, no FK to projects/profiles and content-free bounded fields only.

`delete_owned_project(uuid,integer)` returns state, accepted revision and purge_after. Ownership/missing precedes revision diagnostics; own receipt lookup makes an acknowledged/lost-ACK repeat idempotent even after physical purge. Unknown/foreign ID never gets a synthetic success receipt. First request increments revision once, uses Deleted project / legacy empty sentinel / NULL schema, empty summary, NULL fingerprint, and clears job results/retries/leases. It cancels only this project's active jobs; terminal completed status may remain but its stored result is scrubbed. Strict guarded usage decrement releases reservation once; completed counters are unchanged. Unexpected usage/missing release evidence or owner mismatch raises a stable drift error and rolls back the whole transaction. All extant project rows, including tombstones, still count toward the existing 100 cap; no create/quota/billing adjustment.

Signed uploads are not revocable. One postgres-only constant function returns proposed **300 seconds**; the barrier covers the later of every existing upload deadline and request time plus configured active upload window, then adds that margin. Projects with zero jobs have no issued job capability and barrier=request time. Cleared job paths are re-armed to their canonical owner/project/job/audio path for a FINAL cleanup pass; release markers stay intact, so confirmation cannot decrement storage budget twice. Noncanonical legacy objects are caught by the final prefix inventory check and require operator reconciliation, not invented success. Existing live cleanup claims are retained; claim/mark-success SQL rejects a tombstone's premature cleanup acknowledgement before its barrier. Storage or mark failure retains durable path/claim/accounting evidence.

The barrier remains **UNPROVEN**: an already-running external signed-token mint can be arbitrarily delayed after the SQL reservation returns; SQL cannot atomically stop it or prove Storage's latest completion time. No worker or server adapter is changed in F1. The UI therefore stays disabled. A later separately authorized token/worker lifecycle plus owner-run Storage timing/race proof is required before enabling Delete. No statement here claims the five-minute margin is sufficient in production.

`purge_deleted_projects(uuid[],timestamptz,integer)` is a trusted worker RPC: 1-100 IDs, default batch 25/max 100, explicit finite nonfuture **post-barrier Storage reconciliation timestamp**. It returns project ID plus safe purged/BARRIER_PENDING/INVARIANT_BLOCKED outcome. It locks known receipts/projects/jobs deterministically, checks exact job count, terminal states, empty result/retry/lease fields, absent paths/pending claims/slots, all usage/capacity release markers and referenced daily usage rows, and absence of objects under the project prefix in Storage metadata. Failed checks retain state, update only a bounded failure count/stable code where appropriate, and skip deletion. The worker attestation is trusted input, not proof from SQL; a real final Storage API pass is mandatory. Successful transition marks deleted with the attestation, removes jobs/slots/project, then marks the content-free receipt purged in one transaction. Repeating a purged receipt does nothing destructive. No history/result/usage/receipt TTL prune exists.

`project_deletion_ops()` is read-only counts plus at most 100 project IDs: pending, >2h/>24h, overdue barrier, blocked/missing project, usage/storage release backlog and ownership/purged-state anomalies. Counts of unreleased storage while cleanup waits are informational backlog, not automatic evidence of corruption. No document, source identity, object path, cookie, token, recipient or raw diagnostic is returned; no alerts are sent.

### Admission coverage and explicit F1 limits

The SQL fences owned rename, Duplicate, both save interfaces and reservation replay **before** its old early return. Reserve/media/claim/retry/result completion/failure/slot/progress/cancel/reject paths use the same transaction gate and check active project eligibility where admission/result disclosure is possible. Cleanup/recovery keep their original accounting/backoff mechanics and terminal-only work; new job/project row guards prevent resurrection and moved-owner/project bypass. Owner project SELECT policy hides tombstones from existing list/load/access queries; job SELECT policy hides them from direct authenticated status reads. No DAL change was needed for those session/RLS paths.

**Service-role reads bypass RLS:** existing job status/latest-job routes and executor cancellation checks can still see an owned tombstone's terminal job row through their admin client until purge. They cannot retrieve the erased result, and admission/result RPCs reject it. F1 does not promise generic 404 on those trusted reads or immediate remote-editor detection. Future API/editor work must explicitly handle deletion/unavailable state, Copy draft and reconnect fencing. Current save not-found still yields the existing generic failed UI. This is why F1 alone does not enable Delete or close 5F/5G.

### Lock graph and runtime cost

Conservative global transaction advisory key **(53715,1)** is acquired BEFORE row locking by every replaced mutation function and before direct DML row locking through statement triggers on profiles, projects, jobs, slots, daily usage, capacity, reservation/execution config and reservation attempts. There are nine statement triggers plus three row guards. New owner deletion: global gate -> existing owner advisory key 5371 -> profile -> owned project -> jobs in ID order -> usage/slots. Purge: global gate -> ordered owner/project receipts -> owned project -> ordered jobs -> slots/jobs/project removal. Cleanup/claim/mark/recovery acquire the gate first, then keep their existing row-lock order. The gate removes competing interleavings among these controlled paths, including old job->project vs project->job order, rather than pretending that the old individual orders already match. No network/Storage/provider operation occurs while this SQL transaction gate is held.

Cost: short SQL mutations across accounts serialize, including configuration/usage DML. This is a deliberate conservative foundation, not a measured throughput improvement. Statement triggers do not protect arbitrary manually opened SELECT FOR UPDATE transactions or TRUNCATE/disabled-trigger superuser actions. Trusted production callers must use the reviewed APIs/guarded DML; operator transactions, DDL and account cascades need real lock/deadlock/timeout tests. The migration itself uses bounded table locks/preflight and rolls back on timeout. This lock graph and the larger batch/job-volume cost are **not proven offline**; later tuning must preserve the safety invariant and receive separate review.

### Cascade/fixture impact

Project raw DELETE requires a verified deleted receipt, elapsed barrier and no remaining jobs. Job raw DELETE refuses active/unreleased/path/claim/slot/capability work and refuses bypassing an ongoing deletion receipt. Profile DELETE (including auth.users cascade) refuses while any project, job or unfinished receipt remains. No caller-controlled bypass setting, fixture exemption or relaxed guard exists. A completed project deletion is the prerequisite for later account removal; no account-delete UI was added.

Live suites read, not edited/run; fixture deletion callsites checked now:

- `tests/platform-spike.test.ts:136-138,378,431,638,1006`: direct job/project cleanup may now be refused; arbitrary old seeded accounting requires explicit reconciliation, not guard bypass.
- `tests/reservation-live.test.ts:105-113,215`: direct job/usage fixture teardown followed by project delete needs cleanup-safe order and capability completion.
- `tests/transcription-executor-live.test.ts:116-118,167`: same job/project teardown incompatibility.
- `tests/transcription-executor-gate.spec.ts:766`: direct project cleanup refused until verified purge.
- `tests/tenant-isolation.test.ts:110,114`: trusted project teardown needs the new workflow; existing browser denial assertions remain denial assertions, not a reason to grant DELETE.
- Auth-admin user deletion in these suites also cascades through the new profile guard if rows remain. `tests/caption-presets-live.test.ts:88-92,112,143` deletes account presets, which have no project relation; its direct preset deletes are not changed, but user teardown will be blocked if unrelated unfinished projects/jobs exist.

These opt-in suites must not be run against F1 hosting until owner-approved fixture updates are separately scoped. No test/guard was weakened or deleted here.

### Replaced functions and exact old/new hashes

Hash algorithm is exactly md5(replace(prosrc, E'\r\n', E'\n')); local computation uses only text between each SQL dollar-quote delimiter, UTF-8 with CRLF -> LF, **including body-leading/trailing newlines/comments**. No hash is computed over the whole CREATE statement. The preflight permits only reviewed old/new body hashes for reruns and checks owner, security mode, empty path, exact executor model, policy/ACL/schema/constraint/index drift. Final transaction checks require new body hashes. Table/constraint/policy catalog fingerprints detect incompatible repeat state. Historical functions keep their signatures and ACLs; language-only conversion of the old SQL claim/release bodies to PL/pgSQL permits the gate while retaining return contracts. Five public owner wrappers are unchanged and still verified.

| Replaced signature | Expected before | Expected after | Current original source range |
| --- | --- | --- | --- |
| `project_private.create_owned_project(text)` | `ee78cf382f43dcff9bd25ec950bfbb5f` | `6905b42f462e5be108cf2c91d999dab9` | `supabase/migrations/20261027113758_phase5_stage_c_project_mutations.sql:53-71` |
| `project_private.rename_owned_project(uuid,integer,text)` | `19f74caf9c24d7edb0f3d6341b59730a` | `151a95ac62e322e34d05f5505a7dffb0` | `supabase/migrations/20261027113758_phase5_stage_c_project_mutations.sql:73-98` |
| `project_private.duplicate_owned_project(uuid)` | `cf13ca3c31a485c19540aa21787ee711` | `a03ca240df75b09fcc40ef5b879e40c3` | `supabase/migrations/20261028100000_phase5_stage_d_project_duplicate.sql:55-84` |
| `project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)` | `8e0a4d67f00b0dfba698703a3d3dfa45` | `6769abc3053a8576e284f91915da73c9` | `supabase/migrations/20261028100001_phase5_stage_e_source_identity.sql:180-196` |
| `project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)` | `7d514ae7f264f35efce32ef4010c4f4c` | `cc25d52b8b83f3ad2f1c63193d96eb5d` | `supabase/migrations/20261028100001_phase5_stage_e_source_identity.sql:57-171` |
| `public.reserve_transcription_job(uuid,uuid,bigint,uuid,text)` | `d33efcc49494156e30d0a98ccfa8ce9a` | `26628a45702399bb850fd28e3e090ce0` | `supabase/migrations/20261015074848_phase2_step7_executor_lifecycle.sql:86-276` |
| `public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)` | `94a6508fbaac556d1a96297dd56a3771` | `ef5ab49e43316e8869b7782753ef4147` | `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:41-76` |
| `public.claim_transcription_job(uuid,uuid,text)` | `c2e9af624864c7b1023beb28a769a7a2` | `8b21b0c3223dadd12066cdf7eec7b885` | `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:185-257` |
| `public.retry_transcription_job(uuid,uuid,text)` | `7a44efd5491e94cf9ea839475c511d96` | `9b35b02fc16d81a13a3e96c26d20e818` | `supabase/migrations/20261015074848_phase2_step7_executor_lifecycle.sql:351-424` |
| `public.complete_transcription_job(uuid,text,jsonb,jsonb)` | `2fc22ca5aed760649a9f85909e482b0d` | `c555da0e4ece1b4d1a377478602d9ec6` | `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:260-320` |
| `public.fail_transcription_job(uuid,text,text)` | `c5cd232415a8708c9558a8d3f94a2673` | `cd136fa34a58853a9ff4e628632cbce9` | `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:323-387` |
| `public.acquire_transcription_slot(uuid,text)` | `06881ddd1e4c20a2bc82a5ee294caa44` | `1a7b1867b597ede019db4224c6a7a406` | `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:78-97` |
| `public.release_transcription_slot(uuid,text)` | `676a1b55bd93826005e83ff214a9df71` | `45aebe8301b5a93bab38d52fcbb97926` | `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:99-102` |
| `public.set_transcription_progress(uuid,text,text,integer)` | `b630ec9af10d26acd29b5d78ec7ab499` | `d64d56aa171bffcd243fa492ec1929fb` | `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:103-110` |
| `public.cancel_transcription_job(uuid,uuid)` | `bcc325b5c665cc3cfe329c221e732e2c` | `fa01a5139969125dfed7290679adb245` | `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:112-136` |
| `public.reject_transcription_upload(uuid,uuid,text)` | `643f445e5e95c74e627b67179c174820` | `3c3328bbf9561dd2784f0e0bd76af1e6` | `supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:151-162` |
| `public.cleanup_expired_jobs(integer)` | `58910f18fe441610d7f6691bcec979d3` | `c86b2028f4b684e8c32ee5c3a450decb` | `supabase/migrations/20261015064700_phase2_step6_atomic_reservation.sql:553-613` |
| `public.claim_pending_storage_cleanup(integer,integer)` | `63c28b1321235c5267634136823b40f0` | `51105eea020cf8b7538587b63cb4cb0c` | `supabase/migrations/20261014082501_make_storage_cleanup_retryable.sql:131-171` |
| `public.mark_storage_cleanup_succeeded(uuid,uuid)` | `9e70c69cb97835c3f3ac182f74a29f2f` | `c7846fb7c7141c21202d5001044e439b` | `supabase/migrations/20261015064700_phase2_step6_atomic_reservation.sql:615-663` |
| `public.mark_storage_cleanup_failed(uuid,uuid,text)` | `6d67bde9a5072b586fb6313a5eaf19ff` | `3a9fd6abfbdcf8c88995242aae762a9c` | `supabase/migrations/20261014082501_make_storage_cleanup_retryable.sql:203-246` |
| `public.recover_stale_leases()` | `a244a31e382d10d45a3ff9b5530130ca` | `c20218c07a4db42c6acae2cae30ef30f` | `supabase/migrations/20261015074848_phase2_step7_executor_lifecycle.sql:555-636` |

### Owner-run PRE-CHECK - one read-only result, NOT RUN

Run only under owner authorization in SQL editor **before** applying F1. It reports all 21 replacements plus five unchanged owner wrappers, actual/expected hashes, postgres owner, empty search_path, mode and actual/expected EXECUTE grantees. A missing function or false match is a stop/review condition, not permission to normalize unknown state. This query contains no writes or secret values. New signatures are absent before first application and are independently checked if present by migration preflight; deployed routing/Storage behavior is not proven by this query.

```sql
WITH expected(signature,expected_before,expected_after,expected_definer,expected_authenticated,expected_service_required) AS (VALUES
 ('project_private.create_owned_project(text)','ee78cf382f43dcff9bd25ec950bfbb5f','6905b42f462e5be108cf2c91d999dab9',true,true,false),
 ('project_private.rename_owned_project(uuid,integer,text)','19f74caf9c24d7edb0f3d6341b59730a','151a95ac62e322e34d05f5505a7dffb0',true,true,false),
 ('project_private.duplicate_owned_project(uuid)','cf13ca3c31a485c19540aa21787ee711','a03ca240df75b09fcc40ef5b879e40c3',true,true,false),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)','8e0a4d67f00b0dfba698703a3d3dfa45','6769abc3053a8576e284f91915da73c9',true,true,false),
 ('project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)','7d514ae7f264f35efce32ef4010c4f4c','cc25d52b8b83f3ad2f1c63193d96eb5d',true,true,false),
 ('public.reserve_transcription_job(uuid,uuid,bigint,uuid,text)','d33efcc49494156e30d0a98ccfa8ce9a','26628a45702399bb850fd28e3e090ce0',true,false,true),
 ('public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)','94a6508fbaac556d1a96297dd56a3771','ef5ab49e43316e8869b7782753ef4147',true,false,true),
 ('public.claim_transcription_job(uuid,uuid,text)','c2e9af624864c7b1023beb28a769a7a2','8b21b0c3223dadd12066cdf7eec7b885',true,false,true),
 ('public.retry_transcription_job(uuid,uuid,text)','7a44efd5491e94cf9ea839475c511d96','9b35b02fc16d81a13a3e96c26d20e818',true,false,true),
 ('public.complete_transcription_job(uuid,text,jsonb,jsonb)','2fc22ca5aed760649a9f85909e482b0d','c555da0e4ece1b4d1a377478602d9ec6',true,false,true),
 ('public.fail_transcription_job(uuid,text,text)','c5cd232415a8708c9558a8d3f94a2673','cd136fa34a58853a9ff4e628632cbce9',true,false,true),
 ('public.acquire_transcription_slot(uuid,text)','06881ddd1e4c20a2bc82a5ee294caa44','1a7b1867b597ede019db4224c6a7a406',true,false,true),
 ('public.release_transcription_slot(uuid,text)','676a1b55bd93826005e83ff214a9df71','45aebe8301b5a93bab38d52fcbb97926',true,false,true),
 ('public.set_transcription_progress(uuid,text,text,integer)','b630ec9af10d26acd29b5d78ec7ab499','d64d56aa171bffcd243fa492ec1929fb',true,false,true),
 ('public.cancel_transcription_job(uuid,uuid)','bcc325b5c665cc3cfe329c221e732e2c','fa01a5139969125dfed7290679adb245',true,false,true),
 ('public.reject_transcription_upload(uuid,uuid,text)','643f445e5e95c74e627b67179c174820','3c3328bbf9561dd2784f0e0bd76af1e6',true,false,true),
 ('public.cleanup_expired_jobs(integer)','58910f18fe441610d7f6691bcec979d3','c86b2028f4b684e8c32ee5c3a450decb',true,false,true),
 ('public.claim_pending_storage_cleanup(integer,integer)','63c28b1321235c5267634136823b40f0','51105eea020cf8b7538587b63cb4cb0c',true,false,true),
 ('public.mark_storage_cleanup_succeeded(uuid,uuid)','9e70c69cb97835c3f3ac182f74a29f2f','c7846fb7c7141c21202d5001044e439b',true,false,true),
 ('public.mark_storage_cleanup_failed(uuid,uuid,text)','6d67bde9a5072b586fb6313a5eaf19ff','3a9fd6abfbdcf8c88995242aae762a9c',true,false,true),
 ('public.recover_stale_leases()','a244a31e382d10d45a3ff9b5530130ca','c20218c07a4db42c6acae2cae30ef30f',true,false,true),
 ('public.create_owned_project(text)','b10f016a60b8688e1e832be8bcb24492','b10f016a60b8688e1e832be8bcb24492',false,true,false),
 ('public.rename_owned_project(uuid,integer,text)','48700d970e5d816935da175e919dab90','48700d970e5d816935da175e919dab90',false,true,false),
 ('public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)','cb42c3a2f5750a334b062e11b13f5bd1','cb42c3a2f5750a334b062e11b13f5bd1',false,true,false),
 ('public.duplicate_owned_project(uuid)','d6dd2a156c8aee9b3bd23496418fac1d','d6dd2a156c8aee9b3bd23496418fac1d',false,true,false),
 ('public.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)','e193e1df3db877dcd4d37bc989c7b270','e193e1df3db877dcd4d37bc989c7b270',false,true,false)
), checks AS (
 SELECT e.*,p.oid IS NOT NULL AS function_exists,
   pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n')) AS current_body_hash,
   pg_catalog.pg_get_userbyid(p.proowner) AS actual_owner,'postgres'::text AS expected_owner,
   p.prosecdef AS actual_definer,p.proconfig AS actual_settings,ARRAY['search_path=""']::text[] AS expected_search_path_setting,
   pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS actual_authenticated,
   pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS actual_anon,
   pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE') AS actual_service_role,
   (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,
      'grant_option',a.is_grantable) ORDER BY a.grantee)
    FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.privilege_type='EXECUTE') AS actual_execute_grantees,
   CASE WHEN e.expected_authenticated AND p.pronamespace='public'::regnamespace THEN ARRAY['postgres','authenticated','service_role (optional default)']::text[]
        WHEN e.expected_authenticated THEN ARRAY['postgres','authenticated']::text[]
        ELSE ARRAY['postgres','service_role']::text[] END AS expected_execute_grantees,
   coalesce(p.proowner='postgres'::regrole AND p.prosecdef=e.expected_definer
     AND p.proconfig @> ARRAY['search_path=""']::text[]
     AND pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n')) IN (e.expected_before,e.expected_after)
     AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')=e.expected_authenticated
     AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
     AND (NOT e.expected_service_required OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
     AND (p.pronamespace<>'project_private'::regnamespace OR NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
     AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.privilege_type='EXECUTE' AND (
       (a.grantee<>'postgres'::regrole AND NOT(a.grantee='authenticated'::regrole AND e.expected_authenticated)
        AND NOT(a.grantee='service_role'::regrole AND p.pronamespace='public'::regnamespace))
       OR (a.grantee<>'postgres'::regrole AND a.is_grantable))),false) AS catalog_contract_matches
 FROM expected e LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature)
)
SELECT pg_catalog.jsonb_build_object('functions',(SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) ORDER BY signature) FROM checks c),
  'all_match',(SELECT pg_catalog.bool_and(function_exists AND catalog_contract_matches) FROM checks)) AS phase5_f1_precheck;
```

### Apply/verification order and evidence limits

1. Owner reviews the pre-check result and migration, resolves every *_DRIFT mismatch, and obtains real PostgreSQL parse/runtime/concurrency proof. No local PostgreSQL is available to this agent and SQL was not executed. Static tests cannot certify migration validity.
2. Owner alone may apply the one forward migration in a separately authorized step. Do not modify or reapply historical migrations to force hashes/ACLs to match. Keep Delete disabled and no worker invocation/purge attestation until the worker contract is reviewed.
3. Run `supabase/verification/phase5_stage_f_readonly.sql` after application: ONE jsonb result covers 40 function hashes/modes/ACLs, unexpected private executors/table or column grants, direct browser writes, lifecycle checks, twelve trigger contracts, indexes/RLS/read policies, safe anomaly counts and Data API exposure/settings. All pass booleans and empty unexpected arrays matter; exposed_schemas=NULL is unknown, not a passed private-schema exposure check. Verify Dashboard's actual exposed-schema list separately.
4. Later separately approved worker/API/editor/UI work must prove no post-fence token admission, final post-barrier object absence and real worker attestation, correct no-double-release ledgers, unchanged surviving Duplicate, lost ACK/idempotence, rollback after each partial failure and raw/account cascade rejection. Concurrency matrix: save/delete/reserve/replay/retry/claim/complete/purge, running provider returning late, late signed upload on queued/completed jobs, two tabs/devices, large history/batch saturation and lock timeouts/deadlocks. No genuine race/Storage/SQL acceptance is replaced with static test results.
5. Retain Stage 5G Auth/Storage/RLS/Cron/session/cookie/permission and worker concurrency acceptance and owner visual review. No notification delivery or retention pruning closes in F1. No hosted/production readiness claim.

### Offline verification and commits

Typecheck, lint and targeted contracts/guards are verified before commits; full-suite counts and final path checks are recorded below after the final run.

NOT RUN: SQL of any kind, database/catalog queries, PostgreSQL parser/runtime, migration application, Supabase CLI against a project, live Auth/Storage/provider/cron services, server/browser/Playwright or PNG generation, worker deployment/invocation, email/alerts, retention pruning, deployment and push. Repo env files were not manually read. No guard, allowlist, live suite, historical migration or previous evidence section changed.

F1 verification finding: the first full run had 2 files failing / 7 static-contract failures, 2,583 passed / 54 skipped (98.44s). Existing reservation/executor latest-function scanners require plain $$ delimiters; named tags in the new forward replacements were changed to that existing convention. All 21 body hashes were byte-for-byte unchanged, and no historical test or assertion was edited. An initial delimiter-edit validation stopped before writing because its regex omitted the v2 tag; the interim targeted run therefore repeated the same seven failures. The corrected tag edit preserves all 35 body hashes. The final full rerun below determines acceptance; the initial failures are retained here.

Final F1 offline verification: typecheck and lint PASS. Targeted new/legacy migration contracts plus all four unchanged guards: 7 files / 98 passed. Final full env-safe Vitest: 179 files passed / 6 skipped (185), 2,590 passed / 54 skipped / zero failures (2,645 reported total), 91.93s. Delta versus starting 2,527 passed / 54 skipped: +63 passing, zero deleted tests, zero added/removed skips. Every Vitest invocation stripped RUN_ opt-ins, used envDir:false and maxWorkers:2. The first full/static delimiter failures above were fixed in the new SQL only; no retry option or weakened assertion was used. git diff --check, staged whitespace, append-only prefix and exact four-path allowlist checks PASS. No supabase/.temp file remains changed. Migration NOT APPLIED; no push.

F1 commits: migration 319d5f2; verification SQL + contract tests ef3053e; this evidence is the separate third commit. Actual scope is exactly the four declared allowlist files (no other source, test, migration, snapshot or config changes). Working tree is checked clean after the evidence commit. All commits are local; no push or migration application.


## F1 apply and smoke test

2026-10-29, Asia/Colombo. Docs/SQL/static-tests follow-up only; initial `git status --short` clean at `955e224`. New manual-only rollback: `supabase/rollback/phase5_stage_f_f1_rollback.sql` (outside migrations); new tests: `lib/security/phase5ProjectDeletionRollback.test.ts`; this section is append-only. The F1 migration, existing verification SQL, application code, other tests, snapshots, config and earlier evidence are unchanged. No SQL, server/browser, live service, migration, provider call or push was executed by this agent.

### Apply order and rollback boundary

1. **Before the timed smoke window:** owner reviews F1 and this rollback; retains the reviewed pre-F1 function/ACL inventory and a normal provider backup/recovery plan. Prepare the isolated fixtures below and arrange a short controlled maintenance window. Run the read-only PRE-CHECK below before applying. `all_match` must be true; each current hash must be the reviewed expected-before hash (or the expected-after hash on a reviewed repeat). Resolve mismatches; do not normalize unknown state or edit historical migrations to bypass them.
2. Owner alone applies `supabase/migrations/20261029035714_phase5_stage_f_project_deletion.sql`. This authoring task authorizes **no agent apply**. If application fails before commit, end the aborted transaction with ROLLBACK as appropriate and confirm the prior state; do not run the manual rollback against an unapplied foundation. It is not an automatic down migration.
3. After a successful commit, start the **15-minute smoke clock** and run the complete read-only verification query below. Require all safety booleans true, unexpected grant arrays empty and anomaly counts zero. Confirm actual Dashboard Data API exposure excludes project_private; NULL exposed_schemas is unknown. Keep Delete disabled and do not invoke delete/purge/status mutation workflows as smoke fixtures.
4. Perform the timed checklist. Record outcomes, fixture IDs, UTC timestamps and safe error enums only, without captions, fingerprints, object paths, signed tokens, service keys, cookies or raw provider diagnostics. A timeout/external provider outage is a failed/incomplete smoke item requiring investigation, not automatically proof of a migration defect. Do not mark an unexecuted family as passed.
5. **Only if F1 was applied and a smoke test failed:** quiesce application RPC traffic and workers/in-flight provider work before the owner considers `supabase/rollback/phase5_stage_f_f1_rollback.sql`. The file acquires the same advisory gate then bounded table locks, accepts only known F1/pre-F1 body hashes, restores all 21 pre-F1 definitions and their original language/settings, drops exactly twelve phase5f triggers, restores both prior owner read predicates and revokes PUBLIC/anon/authenticated/service-role EXECUTE on all eight retained new endpoint functions. It does not change their bodies, drop them, grant new rights, edit migration history or alter/drop the private ledger, lifecycle columns or constraint. It verifies the 21 restored hashes/languages/ACLs before commit, then reloads PostgREST schema. Any error rolls back its changes; confirm transaction state rather than assuming a trailing notification proves success.
6. The rollback **refuses** if any project has a lifecycle timestamp or any deletion record is not purged (`F1_ROLLBACK_UNFINISHED_DELETION_REQUIRES_REVIEW`). It leaves all such data intact. Older read policies must not expose live tombstones, and older save/admission behavior must not run around unfinished deletion work. Already-erased captions or purged projects cannot be reconstructed by a function rollback. Such an incident needs owner review/forward repair or a separately reviewed data recovery plan, never raw row deletion to make the guard pass. A quiescent window is essential: SQL checks alone cannot prove that an already-authorized RPC will not resume after rollback.
7. After rollback, use the PRE-CHECK output to require current_body_hash = expected_before for all 21 restored functions (the five unchanged wrappers already match), and the SQL file's final successful assertions to confirm endpoint revocation/trigger/policy state. PostgreSQL owners retain administrative function access; application roles do not. The unchanged F1 verification is an **F1-applied-state** checker and is expected to fail its F1 hashes/endpoint ACL checks after rollback; do not weaken it to label rollback as F1 success. Record the manual rollback without changing supabase_migrations history. Do not blindly reapply F1: its new-function ACL preflight will detect the deliberately revoked endpoint grants; a reviewed forward recovery is needed. No automated rollback or roll-forward is introduced.

### Read-only PRE-CHECK query - before apply (NOT RUN)

This is the existing F1 PRE-CHECK reproduced for a self-contained owner runbook: one JSON result; actual/expected hashes, owner, empty search_path and EXECUTE grantees for every replacement plus the five unchanged wrappers. It contains no writes or secret values.

```sql
WITH expected(signature,expected_before,expected_after,expected_definer,expected_authenticated,expected_service_required) AS (VALUES
 ('project_private.create_owned_project(text)','ee78cf382f43dcff9bd25ec950bfbb5f','6905b42f462e5be108cf2c91d999dab9',true,true,false),
 ('project_private.rename_owned_project(uuid,integer,text)','19f74caf9c24d7edb0f3d6341b59730a','151a95ac62e322e34d05f5505a7dffb0',true,true,false),
 ('project_private.duplicate_owned_project(uuid)','cf13ca3c31a485c19540aa21787ee711','a03ca240df75b09fcc40ef5b879e40c3',true,true,false),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)','8e0a4d67f00b0dfba698703a3d3dfa45','6769abc3053a8576e284f91915da73c9',true,true,false),
 ('project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)','7d514ae7f264f35efce32ef4010c4f4c','cc25d52b8b83f3ad2f1c63193d96eb5d',true,true,false),
 ('public.reserve_transcription_job(uuid,uuid,bigint,uuid,text)','d33efcc49494156e30d0a98ccfa8ce9a','26628a45702399bb850fd28e3e090ce0',true,false,true),
 ('public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)','94a6508fbaac556d1a96297dd56a3771','ef5ab49e43316e8869b7782753ef4147',true,false,true),
 ('public.claim_transcription_job(uuid,uuid,text)','c2e9af624864c7b1023beb28a769a7a2','8b21b0c3223dadd12066cdf7eec7b885',true,false,true),
 ('public.retry_transcription_job(uuid,uuid,text)','7a44efd5491e94cf9ea839475c511d96','9b35b02fc16d81a13a3e96c26d20e818',true,false,true),
 ('public.complete_transcription_job(uuid,text,jsonb,jsonb)','2fc22ca5aed760649a9f85909e482b0d','c555da0e4ece1b4d1a377478602d9ec6',true,false,true),
 ('public.fail_transcription_job(uuid,text,text)','c5cd232415a8708c9558a8d3f94a2673','cd136fa34a58853a9ff4e628632cbce9',true,false,true),
 ('public.acquire_transcription_slot(uuid,text)','06881ddd1e4c20a2bc82a5ee294caa44','1a7b1867b597ede019db4224c6a7a406',true,false,true),
 ('public.release_transcription_slot(uuid,text)','676a1b55bd93826005e83ff214a9df71','45aebe8301b5a93bab38d52fcbb97926',true,false,true),
 ('public.set_transcription_progress(uuid,text,text,integer)','b630ec9af10d26acd29b5d78ec7ab499','d64d56aa171bffcd243fa492ec1929fb',true,false,true),
 ('public.cancel_transcription_job(uuid,uuid)','bcc325b5c665cc3cfe329c221e732e2c','fa01a5139969125dfed7290679adb245',true,false,true),
 ('public.reject_transcription_upload(uuid,uuid,text)','643f445e5e95c74e627b67179c174820','3c3328bbf9561dd2784f0e0bd76af1e6',true,false,true),
 ('public.cleanup_expired_jobs(integer)','58910f18fe441610d7f6691bcec979d3','c86b2028f4b684e8c32ee5c3a450decb',true,false,true),
 ('public.claim_pending_storage_cleanup(integer,integer)','63c28b1321235c5267634136823b40f0','51105eea020cf8b7538587b63cb4cb0c',true,false,true),
 ('public.mark_storage_cleanup_succeeded(uuid,uuid)','9e70c69cb97835c3f3ac182f74a29f2f','c7846fb7c7141c21202d5001044e439b',true,false,true),
 ('public.mark_storage_cleanup_failed(uuid,uuid,text)','6d67bde9a5072b586fb6313a5eaf19ff','3a9fd6abfbdcf8c88995242aae762a9c',true,false,true),
 ('public.recover_stale_leases()','a244a31e382d10d45a3ff9b5530130ca','c20218c07a4db42c6acae2cae30ef30f',true,false,true),
 ('public.create_owned_project(text)','b10f016a60b8688e1e832be8bcb24492','b10f016a60b8688e1e832be8bcb24492',false,true,false),
 ('public.rename_owned_project(uuid,integer,text)','48700d970e5d816935da175e919dab90','48700d970e5d816935da175e919dab90',false,true,false),
 ('public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)','cb42c3a2f5750a334b062e11b13f5bd1','cb42c3a2f5750a334b062e11b13f5bd1',false,true,false),
 ('public.duplicate_owned_project(uuid)','d6dd2a156c8aee9b3bd23496418fac1d','d6dd2a156c8aee9b3bd23496418fac1d',false,true,false),
 ('public.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)','e193e1df3db877dcd4d37bc989c7b270','e193e1df3db877dcd4d37bc989c7b270',false,true,false)
), checks AS (
 SELECT e.*,p.oid IS NOT NULL AS function_exists,
   pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n')) AS current_body_hash,
   pg_catalog.pg_get_userbyid(p.proowner) AS actual_owner,'postgres'::text AS expected_owner,
   p.prosecdef AS actual_definer,p.proconfig AS actual_settings,ARRAY['search_path=""']::text[] AS expected_search_path_setting,
   pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS actual_authenticated,
   pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS actual_anon,
   pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE') AS actual_service_role,
   (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,
      'grant_option',a.is_grantable) ORDER BY a.grantee)
    FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.privilege_type='EXECUTE') AS actual_execute_grantees,
   CASE WHEN e.expected_authenticated AND p.pronamespace='public'::regnamespace THEN ARRAY['postgres','authenticated','service_role (optional default)']::text[]
        WHEN e.expected_authenticated THEN ARRAY['postgres','authenticated']::text[]
        ELSE ARRAY['postgres','service_role']::text[] END AS expected_execute_grantees,
   coalesce(p.proowner='postgres'::regrole AND p.prosecdef=e.expected_definer
     AND p.proconfig @> ARRAY['search_path=""']::text[]
     AND pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n')) IN (e.expected_before,e.expected_after)
     AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')=e.expected_authenticated
     AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
     AND (NOT e.expected_service_required OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
     AND (p.pronamespace<>'project_private'::regnamespace OR NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
     AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.privilege_type='EXECUTE' AND (
       (a.grantee<>'postgres'::regrole AND NOT(a.grantee='authenticated'::regrole AND e.expected_authenticated)
        AND NOT(a.grantee='service_role'::regrole AND p.pronamespace='public'::regnamespace))
       OR (a.grantee<>'postgres'::regrole AND a.is_grantable))),false) AS catalog_contract_matches
 FROM expected e LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature)
)
SELECT pg_catalog.jsonb_build_object('functions',(SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) ORDER BY signature) FROM checks c),
  'all_match',(SELECT pg_catalog.bool_and(function_exists AND catalog_contract_matches) FROM checks)) AS phase5_f1_precheck;
```

### Read-only verification query - after apply (NOT RUN)

Exact text of `supabase/verification/phase5_stage_f_readonly.sql`, reproduced without editing that file. One JSON result. Runtime locks, provider behavior, real Storage deletion and worker truthfulness remain outside what this query can prove.

```sql
-- Stage 5F F1; SELECT-only, ONE jsonb result. Owner-run AFTER migration application.
-- Catalog checks and counts cannot prove Storage bytes, races or SQL runtime safety.
WITH expected(signature,definer,source_hash,authenticated_execute,service_execute) AS (VALUES
 ('project_private.deletion_gate()',true,'3dc07d242b14c89e483819ef0ff9b5c1',false,false),
 ('project_private.deletion_statement_gate()',true,'c0a89d2960d74d6008ac7b3b36da6abe',false,false),
 ('project_private.deletion_capability_margin_seconds()',false,'930bd2ae77dced9df6e1bde1c46a216c',false,false),
 ('project_private.delete_owned_project(uuid,integer)',true,'a57720057cd9c04d4bfee7453a4c957a',true,false),
 ('public.delete_owned_project(uuid,integer)',false,'5e5025241c0f1eb1a0c459fcb6ffc098',true,false),
 ('project_private.project_deletion_status(uuid)',true,'5e5f9a933a263b2f415787fe9aa56fe9',true,false),
 ('public.project_deletion_status(uuid)',false,'6061065cb3716945f97d5068be7c75fc',true,false),
 ('project_private.purge_deleted_projects(uuid[],timestamp with time zone,integer)',true,'d475a8751deaa48069a71a4725bf2a6f',false,false),
 ('public.purge_deleted_projects(uuid[],timestamp with time zone,integer)',true,'186c95cfa6991587100ddc6103b6b4d8',false,true),
 ('project_private.project_deletion_ops()',true,'28a5eef3e56af61488586c682a282d4a',false,false),
 ('public.project_deletion_ops()',true,'a901732f03b7c88ec297037a79fd053e',false,true),
 ('project_private.create_owned_project(text)',true,'6905b42f462e5be108cf2c91d999dab9',true,false),
 ('project_private.rename_owned_project(uuid,integer,text)',true,'151a95ac62e322e34d05f5505a7dffb0',true,false),
 ('project_private.duplicate_owned_project(uuid)',true,'a03ca240df75b09fcc40ef5b879e40c3',true,false),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',true,'6769abc3053a8576e284f91915da73c9',true,false),
 ('project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)',true,'cc25d52b8b83f3ad2f1c63193d96eb5d',true,false),
 ('public.reserve_transcription_job(uuid,uuid,bigint,uuid,text)',true,'26628a45702399bb850fd28e3e090ce0',false,true),
 ('public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)',true,'ef5ab49e43316e8869b7782753ef4147',false,true),
 ('public.claim_transcription_job(uuid,uuid,text)',true,'8b21b0c3223dadd12066cdf7eec7b885',false,true),
 ('public.retry_transcription_job(uuid,uuid,text)',true,'9b35b02fc16d81a13a3e96c26d20e818',false,true),
 ('public.complete_transcription_job(uuid,text,jsonb,jsonb)',true,'c555da0e4ece1b4d1a377478602d9ec6',false,true),
 ('public.fail_transcription_job(uuid,text,text)',true,'cd136fa34a58853a9ff4e628632cbce9',false,true),
 ('public.acquire_transcription_slot(uuid,text)',true,'1a7b1867b597ede019db4224c6a7a406',false,true),
 ('public.release_transcription_slot(uuid,text)',true,'45aebe8301b5a93bab38d52fcbb97926',false,true),
 ('public.set_transcription_progress(uuid,text,text,integer)',true,'d64d56aa171bffcd243fa492ec1929fb',false,true),
 ('public.cancel_transcription_job(uuid,uuid)',true,'fa01a5139969125dfed7290679adb245',false,true),
 ('public.reject_transcription_upload(uuid,uuid,text)',true,'3c3328bbf9561dd2784f0e0bd76af1e6',false,true),
 ('public.cleanup_expired_jobs(integer)',true,'c86b2028f4b684e8c32ee5c3a450decb',false,true),
 ('public.claim_pending_storage_cleanup(integer,integer)',true,'51105eea020cf8b7538587b63cb4cb0c',false,true),
 ('public.mark_storage_cleanup_succeeded(uuid,uuid)',true,'c7846fb7c7141c21202d5001044e439b',false,true),
 ('public.mark_storage_cleanup_failed(uuid,uuid,text)',true,'3a9fd6abfbdcf8c88995242aae762a9c',false,true),
 ('public.recover_stale_leases()',true,'c20218c07a4db42c6acae2cae30ef30f',false,true),
 ('project_private.guard_project_deletion()',true,'ce2fa8ad7ccd00a2289b1d4a7760ff00',false,false),
 ('project_private.guard_job_deletion()',true,'7c449239c1801ddfbc4cdd7a18db77c0',false,false),
 ('project_private.guard_account_deletion()',true,'e9d9cc970d735b08e7ee2960b23c8b16',false,false),
 ('public.create_owned_project(text)',false,'b10f016a60b8688e1e832be8bcb24492',true,false),
 ('public.rename_owned_project(uuid,integer,text)',false,'48700d970e5d816935da175e919dab90',true,false),
 ('public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',false,'cb42c3a2f5750a334b062e11b13f5bd1',true,false),
 ('public.duplicate_owned_project(uuid)',false,'d6dd2a156c8aee9b3bd23496418fac1d',true,false),
 ('public.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)',false,'e193e1df3db877dcd4d37bc989c7b270',true,false)
), functions AS (
 SELECT e.signature,e.source_hash AS expected_body_hash,
   pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n')) AS actual_body_hash,
   p.oid IS NOT NULL AS function_exists,p.proowner='postgres'::regrole AS owner_matches,
   p.prosecdef=e.definer AS security_matches,p.proconfig @> ARRAY['search_path=""']::text[] AS empty_search_path,
   pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
   pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute,
   NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS anon_denied,
   coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('grantee',a.grantee::regrole::text,'grant_option',a.is_grantable) ORDER BY a.grantee)
     FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.privilege_type='EXECUTE'),'[]'::jsonb) AS grantees,
   NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
     WHERE a.privilege_type='EXECUTE' AND (
       (a.grantee<>'postgres'::regrole AND NOT(a.grantee='authenticated'::regrole AND e.authenticated_execute)
         AND NOT(a.grantee='service_role'::regrole AND p.pronamespace='public'::regnamespace))
       OR (a.grantee<>'postgres'::regrole AND a.is_grantable))) AS grantees_match,
   pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')=e.authenticated_execute AS authenticated_matches,
   (NOT e.service_execute OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
     AND (p.pronamespace<>'project_private'::regnamespace OR NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')) AS service_matches
 FROM expected e LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature)
), private_grants AS (
 SELECT c.relname,'table'::text AS kind,a.grantee::regrole::text AS grantee
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
 WHERE n.nspname='project_private' AND c.relkind IN ('r','p','S') AND a.grantee<>c.relowner
 UNION ALL
 SELECT c.relname,'column',a.grantee::regrole::text FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_catalog.pg_attribute att ON att.attrelid=c.oid CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
 WHERE n.nspname='project_private' AND a.grantee<>c.relowner
), direct_writes AS (
 SELECT role_name,table_name,pg_catalog.has_table_privilege(role_name,table_name,'INSERT,UPDATE,DELETE')
   OR pg_catalog.has_any_column_privilege(role_name,table_name,'INSERT,UPDATE') AS allowed
 FROM (VALUES('anon'),('authenticated')) roles(role_name) CROSS JOIN (VALUES('public.projects'),('public.transcription_jobs')) targets(table_name)
), public_writes AS (
 SELECT a.privilege_type FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
 WHERE c.oid IN ('public.projects'::regclass,'public.transcription_jobs'::regclass) AND a.grantee=0 AND a.privilege_type IN ('INSERT','UPDATE','DELETE')
 UNION ALL
 SELECT a.privilege_type FROM pg_catalog.pg_attribute att CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
 WHERE att.attrelid IN ('public.projects'::regclass,'public.transcription_jobs'::regclass) AND a.grantee=0 AND a.privilege_type IN ('INSERT','UPDATE')
), unexpected_private AS (
 SELECT p.oid::regprocedure::text AS signature FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='project_private' AND (pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
   OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
   OR (pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AND NOT EXISTS(
     SELECT 1 FROM expected e WHERE pg_catalog.to_regprocedure(e.signature)=p.oid AND e.authenticated_execute)))
), constraints AS (
 SELECT c.conrelid::regclass::text AS relation,c.conname,c.contype,c.convalidated,pg_catalog.pg_get_constraintdef(c.oid) AS definition,
   pg_catalog.obj_description(c.oid,'pg_constraint') AS marker
 FROM pg_catalog.pg_constraint c WHERE c.conrelid='project_private.project_deletions'::regclass
   OR (c.conrelid='public.projects'::regclass AND c.conname='projects_deletion_lifecycle_check')
), expected_triggers(table_name,trigger_name,function_signature,expected_type) AS (VALUES
 ('public.profiles','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.projects','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_jobs','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_execution_slots','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.user_usage_daily','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_storage_capacity','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_reservation_config','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_execution_config','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_reservation_attempts','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.projects','phase5f_project_guard','project_private.guard_project_deletion()',31),
 ('public.transcription_jobs','phase5f_job_guard','project_private.guard_job_deletion()',31),
 ('public.profiles','phase5f_account_guard','project_private.guard_account_deletion()',11)
), triggers AS (
 SELECT e.*,t.tgenabled,t.tgtype,t.tgfoid=pg_catalog.to_regprocedure(e.function_signature) AS function_matches,
   pg_catalog.pg_get_triggerdef(t.oid) AS definition
 FROM expected_triggers e LEFT JOIN pg_catalog.pg_trigger t ON t.tgrelid=pg_catalog.to_regclass(e.table_name) AND t.tgname=e.trigger_name AND NOT t.tgisinternal
), policies AS (
 SELECT p.polrelid::regclass::text AS relation,p.polname,p.polcmd,p.polroles,p.polpermissive,
   pg_catalog.pg_get_expr(p.polqual,p.polrelid) AS predicate,
   pg_catalog.obj_description(p.oid,'pg_policy')='phase5-f1:'||pg_catalog.md5(pg_catalog.pg_get_expr(p.polqual,p.polrelid)) AS marker_matches
 FROM pg_catalog.pg_policy p WHERE p.polrelid IN ('public.projects'::regclass,'public.transcription_jobs'::regclass)
), indexes AS (
 SELECT c.relname,i.indisready,i.indisvalid,pg_catalog.pg_get_indexdef(i.indexrelid) AS definition
 FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid=i.indexrelid
 WHERE i.indexrelid IN (pg_catalog.to_regclass('public.projects_deletion_due'),pg_catalog.to_regclass('project_private.project_deletions_due'))
)
SELECT pg_catalog.jsonb_build_object(
 'functions',(SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(f) ORDER BY signature) FROM functions f),
 'function_bodies_hash_list',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('signature',signature,'expected',expected_body_hash,'actual',actual_body_hash) ORDER BY signature) FROM functions),
 'functions_pass',(SELECT pg_catalog.bool_and(coalesce(function_exists AND owner_matches AND security_matches AND empty_search_path AND anon_denied AND grantees_match AND authenticated_matches AND service_matches AND expected_body_hash=actual_body_hash,false)) FROM functions),
 'unexpected_private_execute',coalesce((SELECT pg_catalog.jsonb_agg(u) FROM unexpected_private u),'[]'::jsonb),
 'private_table_grants',coalesce((SELECT pg_catalog.jsonb_agg(g) FROM private_grants g),'[]'::jsonb),
 'private_tables_pass',NOT EXISTS(SELECT 1 FROM private_grants),
 'direct_table_writes',(SELECT pg_catalog.jsonb_agg(d) FROM direct_writes d),
 'direct_writes_denied',NOT EXISTS(SELECT 1 FROM direct_writes WHERE allowed) AND NOT EXISTS(SELECT 1 FROM public_writes),
 'constraints',(SELECT pg_catalog.jsonb_agg(c) FROM constraints c),
 'constraints_validated',(SELECT pg_catalog.bool_and(convalidated) FROM constraints)
   AND EXISTS(SELECT 1 FROM constraints WHERE relation='projects' OR relation='public.projects')
   AND NOT EXISTS(SELECT 1 FROM constraints WHERE contype='f'),
 'triggers',(SELECT pg_catalog.jsonb_agg(t) FROM triggers t),
 'triggers_pass',(SELECT pg_catalog.bool_and(coalesce(tgenabled='O' AND function_matches AND tgtype=expected_type,false)) FROM triggers),
 'policies',(SELECT pg_catalog.jsonb_agg(p) FROM policies p),
 'read_policies_pass',(SELECT count(*)=2 AND pg_catalog.bool_and(coalesce(marker_matches,false) AND polroles=ARRAY['authenticated'::regrole::oid] AND polpermissive AND predicate LIKE '%deletion_requested_at%') FROM policies WHERE polcmd='r'),
 'indexes',(SELECT pg_catalog.jsonb_agg(i) FROM indexes i),
 'indexes_ready',(SELECT count(*)=2 AND pg_catalog.bool_and(indisready AND indisvalid) FROM indexes),
 'lifecycle_anomalies',(SELECT count(*) FROM public.projects p WHERE p.deletion_requested_at IS NOT NULL AND (
   p.purge_after IS NULL OR p.caption_document<>'{}'::jsonb OR p.document_schema_version IS NOT NULL OR p.source_metadata<>'{}'::jsonb OR p.source_fingerprint IS NOT NULL OR p.title<>'Deleted project'
   OR NOT EXISTS(SELECT 1 FROM project_private.project_deletions d WHERE d.project_id=p.id AND d.owner_id=p.owner_id AND d.requested_at=p.deletion_requested_at AND d.purge_after=p.purge_after))),
 'job_anomalies',(SELECT count(*) FROM public.transcription_jobs j JOIN public.projects p ON p.id=j.project_id WHERE p.deletion_requested_at IS NOT NULL AND (
   j.owner_id<>p.owner_id OR j.status IN ('reserved','uploading','queued','processing') OR j.result_document IS NOT NULL OR j.result_metadata IS NOT NULL OR j.retry_available_until IS NOT NULL OR j.lease_owner IS NOT NULL OR j.lease_expiry IS NOT NULL OR j.usage_reservation_released_at IS NULL)),
 'missing_project_receipts',(SELECT count(*) FROM project_private.project_deletions d WHERE d.state<>'purged' AND NOT EXISTS(SELECT 1 FROM public.projects p WHERE p.id=d.project_id AND p.owner_id=d.owner_id)),
 'ledger_rls',(SELECT relrowsecurity AND relowner='postgres'::regrole FROM pg_catalog.pg_class WHERE oid='project_private.project_deletions'::regclass),
 'project_rls',(SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.projects'::regclass),
 'jobs_rls',(SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.transcription_jobs'::regclass),
 'private_schema_usage',pg_catalog.has_schema_privilege('authenticated','project_private','USAGE'),
 'exposed_schemas',pg_catalog.current_setting('pgrst.db_schemas',true),
 'exposure_role_settings',(SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x)) FROM pg_catalog.pg_db_role_setting x WHERE EXISTS(SELECT 1 FROM pg_catalog.unnest(x.setconfig) v WHERE v LIKE 'pgrst.db_schemas=%')),
 'runtime_proof','NOT RUN: catalog/data counts cannot prove Storage reconciliation, lock safety, capability expiry or worker truthfulness'
) AS phase5_stage_f_verification;
```

### Preparation outside the 15-minute window

Use consenting isolated test accounts A and B with spare existing project/storage/rate capacity; never raise quotas or change credentials for this check. Close other editing tabs and take a safe baseline of their daily usage counters and global storage reservations. Have one supported 10-20 second local MP4 ready for real end-to-end transcription, and a somewhat longer supported clip ready so cancellation can catch an actual processing job. Source video stays local; only the normal extracted audio is uploaded. A paid real transcription is an **owner-run** action, not something performed by this agent.

Prepare one dedicated B-owned failure project and a valid uploaded audio/wav reservation **without starting its executor**. Use the existing trusted fixture setup mechanism (not a whole live suite), with correct declared source duration/size/type and exact expected audio bytes/MIME. Record B's account/project/job IDs. Keep this fixture younger than its existing upload deadline and not leased/claimed. Preparing it on B avoids blocking A's one-active-job limit. No service key/signed URL is pasted into the runbook or output. If this fixture cannot be prepared safely, mark the failure/retry/cleanup-injection items NOT RUN; the 15-minute check then is incomplete, not a pass. Do not run the old live fixture suites: F1 guards intentionally reject their unsafe teardown.

The timed checklist is a fast smoke gate **assuming this preparation**, not a proof that any provider request finishes within 15 minutes. Stop and record a slow/failed external dependency; do not weaken a bound, bypass a guard or modify production settings to force a green result. Mutation examples below are owner-only fixture actions, clearly distinct from the two read-only catalog queries. Replace every `<...>` UUID placeholder and confirm ownership before running. Run each indicated action to completion/autocommit; never wrap this whole checklist in BEGIN, because the Edge callback needs an independent committed connection.

### Timed smoke checklist - target 15 minutes after successful apply

| Time | Owner action and function family | Expected result / failure criterion |
| --- | --- | --- |
| 0-2 min | Run the verification query above; check Cron's existing enabled recovery/cleanup schedules in Dashboard. | All relevant pass booleans true, unexpected arrays empty, anomaly counts zero. Schedules remain five-minute recovery and hourly cleanup. This checks configuration, not an elapsed-hour SLO. |
| 2-4 min | On A, New project; open it; add/edit a cue and wait for Saved. Reopen and confirm the edit. Rename from dashboard, then Duplicate and open the copy. | Create succeeds within the existing cap, edited document persists, rename increments revision, copy has saved captions/settings but no jobs/local source/fingerprint. No permission/SQL errors. Covers private create, v2 save, rename and Duplicate. |
| 4-5 min | With A's supported saved project idle, perform the same-document legacy PUT below. | HTTP 200, changed:false, same revision; legacy save delegates safely and preserves source identity when summary is unchanged. Do not race an autosave or rebase a 409 automatically. |
| 5-8 min | On A, create a fresh empty transcription-smoke project, select the short local video, accept the normal source confirmation and transcribe to completion. | Upload/reservation succeeds, job moves through processing, captions appear, editor reaches Saved. Reserve media + reserve job, initial claim, slot acquisition/progress, completion and slot release all work. Completed usage increments once; immediate cleanup should clear the job's object path and pending flag and release storage once. Provider slowness is recorded, not hidden. |
| 8-10 min | Use another fresh A-owned cancellation-smoke project and start the longer fixture. Observe an actual processing/running state, then Cancel. | Job becomes cancelled, no late completion replaces captions, lease/slot and reserved usage are released once. A job that completed before Cancel does **not** prove the running cancellation path; record it as not exercised. Only this fixture is cancelled. |
| 10-12 min | On B's prepared fixture, execute the controlled claim/fail/retry/fail/mark-cleanup-failed sequence below. Then call reject-upload on this terminal fixture as the documented safe no-op. | First failure has a retry window and releases usage once; retry is attempt 2 without a second usage reservation; second failure is terminal, no result, and issues a cleanup claim. Stable cleanup failure clears that claim and schedules backoff. Terminal reject-upload call leaves status/error unchanged. This is a synthetic DB failure path, **not** a claimed natural Gemini outage. |
| 12-14 min | After the fixture's cleanup_next_attempt_at is due (normally one-minute backoff), run recover_stale_leases and trigger the existing cleanup Edge function in separate committed calls. Poll safe history/fixture status. | Recovery returns >=0, never -1. Edge reports success:true/retryable mode and history completed; at least the eligible known pending fixture object is actually removed, cleanup_pending=false, path cleared and storage release marker present. HTTP 200 alone or an empty batch is insufficient. Do not shorten a deadline or forge a worker acknowledgement. |
| 14-15 min | Recheck A's saved document/rename/copy, fixture statuses, slots and usage baselines; inspect latest cleanup run. | Surviving saved captions remain; no processing slot for terminal fixtures; no double usage/storage release; no new SQL/permission errors. Existing Delete stays disabled. Record each item PASS/FAIL/NOT RUN. |

**Legacy no-op save:** in the logged-in production app's DevTools console, on the A-owned current project URL, with no pending edits or other tabs writing. Uses only existing same-origin APIs and prints only a receipt, never document content or credentials. GET returns the snapshot directly; supported persisted document kind must be current. The omitted sourceFingerprint selects the existing legacy contract. A 409 means stop/recheck the latest saved state, not force a revision.

```javascript
const projectId = new URL(location.href).searchParams.get('project');
if (!projectId) throw new Error('Open the isolated owned smoke project first.');
const endpoint = `/api/projects/${encodeURIComponent(projectId)}/document`;
const loaded = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store' });
if (!loaded.ok) throw new Error(`Load failed: ${loaded.status}`);
const snapshot = await loaded.json();
if (snapshot.kind !== 'current') throw new Error('Save a supported document first.');
const saved = await fetch(endpoint, {
  method: 'PUT', credentials: 'same-origin', cache: 'no-store',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ expectedRevision: snapshot.revision, document: snapshot.document,
    documentSchemaVersion: snapshot.document.version, title: snapshot.title,
    sourceMetadata: snapshot.sourceMetadata })
});
if (!saved.ok) throw new Error(`Legacy save failed: ${saved.status}`);
const receipt = await saved.json();
if (receipt.changed !== false || receipt.revision !== snapshot.revision)
  throw new Error('Expected an unchanged saved snapshot; investigate.');
console.log({ status: saved.status, changed: receipt.changed, revision: receipt.revision });
```

**Controlled B-only failure sequence (MUTATING, owner-run, NOT RUN by agent):** fill the same B account/job UUIDs consistently. Check the selected row belongs to B and is the prepared unclaimed audio fixture before running; never substitute a real user's live job. Each statement is a separate intentional fixture transition, with normal database counters/leases; do not edit job status/counters directly. First CLAIMED -> FAILED with retry_available:true -> retry CLAIMED -> FAILED with retry_available:false/cleanup_claim_issued:true -> recorded:true. The final rejection call is expected to be a no-op on the already-terminal job, not a full invalid-upload integration test.

```sql
SELECT outcome_code
FROM public.claim_transcription_job('<OWNER_B_UUID>'::uuid,'<FAIL_JOB_UUID>'::uuid,'f1-smoke-failure');

SELECT outcome_code,retry_until IS NOT NULL AS retry_available
FROM public.fail_transcription_job('<FAIL_JOB_UUID>'::uuid,'f1-smoke-failure','PROVIDER_FAILED');

SELECT outcome_code
FROM public.retry_transcription_job('<OWNER_B_UUID>'::uuid,'<FAIL_JOB_UUID>'::uuid,'f1-smoke-retry');

SELECT outcome_code,retry_until IS NOT NULL AS retry_available,cleanup_token IS NOT NULL AS cleanup_claim_issued
FROM public.fail_transcription_job('<FAIL_JOB_UUID>'::uuid,'f1-smoke-retry','PROVIDER_FAILED');

SELECT public.mark_storage_cleanup_failed('<FAIL_JOB_UUID>'::uuid,
  (SELECT j.cleanup_claim_token FROM public.transcription_jobs j
    WHERE j.id='<FAIL_JOB_UUID>'::uuid AND j.owner_id='<OWNER_B_UUID>'::uuid),
  'STORAGE_DELETE_FAILED') AS recorded;

SELECT public.reject_transcription_upload('<OWNER_B_UUID>'::uuid,'<FAIL_JOB_UUID>'::uuid,'MEDIA_MISMATCH');
```

Stop at the first unexpected outcome; do not continue the sequence after a claim failure. The injected cleanup failure deliberately tests retry persistence against the valid object; it is not an instruction to cause an actual Storage outage. Expect error_code=PROVIDER_FAILED after the terminal rejection no-op, attempt_count=2, no result/lease/retry window and one cleanup attempt/backoff. Check UI/API status as B to confirm a safe failed-job presentation. The invalid-upload *active-job* branch, real provider error delivery, repeated five-failure alert threshold and actual two-hour retry expiry remain separate runtime tests; smoke invocation is not full branch coverage.

**Existing cleanup/recovery invocation (MUTATING operational calls, NOT RUN):** these are the routines already invoked by Cron, not new schedules or new worker code. Owner-triggered cleanup can process other genuinely due jobs exactly as the existing scheduled worker would, so use the agreed maintenance window. First call returns a nonnegative recovered count; the second returns a pg_net request ID, not proof of successful cleanup. Run the second only once the B fixture's normal next attempt is due. If scheduled cleanup already cleared the fixture, record that observed nonempty run and the fixture transition instead; an additional empty manual run is not a failure by itself. The request is dispatched after commit. Do not print/decrypt Vault secrets or use force-failure hooks.

```sql
SELECT public.recover_stale_leases() AS recovered;
```

```sql
SELECT public.trigger_cleanup_edge_function() AS request_id;
```

Then read the following owner-only **safe monitoring query** (fill UUIDs). It returns flags/counts, not audio paths, tokens or result content. Require a new completed edge cleanup run with items_processed>=1 **and** cleared fixture path/pending state with release markers; verify the fixture rather than assuming a successful unrelated batch proves it. If scheduled cleanup won the race, inspect the recorded run that cleared the fixture rather than only the newest empty run. Inspect the Edge response/history for partial failure (the function may return HTTP 200 with success:false). If an unrelated backlog prevents this within the window, record the smoke incomplete; do not delete rows or release capacity manually.

```sql
SELECT pg_catalog.jsonb_build_object(
  'fixture',(SELECT pg_catalog.jsonb_build_object('id',j.id,'status',j.status,'attempt',j.attempt_count,
    'error_code',j.error_code,'has_result',j.result_document IS NOT NULL,
    'cleanup_pending',j.cleanup_pending,'has_path',j.audio_path IS NOT NULL,
    'cleanup_attempts',j.cleanup_attempt_count,'cleanup_due',j.cleanup_next_attempt_at<=pg_catalog.clock_timestamp(),
    'usage_released',j.usage_reservation_released_at IS NOT NULL,
    'storage_released',j.storage_budget_released_at IS NOT NULL,
    'has_lease',j.lease_owner IS NOT NULL OR j.lease_expiry IS NOT NULL,
    'has_slot',EXISTS(SELECT 1 FROM public.transcription_execution_slots s WHERE s.job_id=j.id))
    FROM public.transcription_jobs j WHERE j.id='<FAIL_JOB_UUID>'::uuid AND j.owner_id='<OWNER_B_UUID>'::uuid),
  'latest_cleanup',(SELECT pg_catalog.to_jsonb(r) FROM (SELECT executed_at,status,items_processed
    FROM public.cleanup_run_history WHERE job_type='edge_storage_cleanup'
      AND executed_at>=pg_catalog.clock_timestamp()-interval '15 minutes'
    ORDER BY executed_at DESC LIMIT 1) r),
  'usage',(SELECT pg_catalog.jsonb_agg(u) FROM (SELECT user_id,usage_date,reserved_count,completed_count,reserved_audio_bytes,completed_audio_bytes
    FROM public.user_usage_daily WHERE user_id IN ('<OWNER_A_UUID>'::uuid,'<OWNER_B_UUID>'::uuid)
      AND usage_date=(pg_catalog.clock_timestamp() AT TIME ZONE 'utc')::date) u),
  'reserved_storage',(SELECT reserved_bytes FROM public.transcription_storage_capacity WHERE singleton)
) AS f1_smoke_monitor;
```

Function-family coverage: create; rename; Duplicate; legacy/v2 save; media/job reservation; initial claim; slot acquire/progress/complete/release; running cancel; controlled fail/retry; terminal rejected-upload no-op; expire/claim/mark-success via the existing Edge pipeline; explicit mark-failure/backoff; lease recovery. This accounts for all **21 replaced functions**. No live fixture teardown is attempted through raw project/job/account DELETE: F1 deliberately blocks unsafe cascades. Leave fixture cleanup to its normal durable workflow and record any remaining valid barrier/backoff rather than bypassing it.

### What this smoke cannot prove

The 15-minute target does not establish expired 23h objects, the healthy-scheduler 24h SLO, real elapsed Cron scheduling, prolonged lease death/recovery, old signed capabilities, delayed token mint, fifth-slot/account races, complete provider error branches, new delete/purge runtime correctness, cross-tab/session/cookie races or production throughput under the global gate. Keep Stage 5G and the later worker/API/UI gates open. Delete stays disabled. No retention pruning or notification sender is introduced. Rollback hash/language/ACL checks are authored static contracts, not proof that PostgreSQL executes the script successfully; no SQL was parsed/executed against a database here.

### Follow-up verification

Verification counts and the final three-path scope check are appended after execution below. No apply or push.

Follow-up results: typecheck, lint and git diff --check PASS. Targeted rollback/F1 contracts plus the four unchanged repository guards: 6 files / 115 passed. Full env-safe Vitest: 180 files passed / 6 skipped (186), 2,628 passed / 54 skipped / zero failures (2,683 reported total), 107.00s; delta +38 passing from F1, zero deleted tests and zero skip change. Every run stripped RUN_ opt-ins, used envDir:false and maxWorkers:2. Lexical delimiter/parenthesis checks are not PostgreSQL parsing. Original evidence prefix and F1 migration/verification bytes remain unchanged. Exact scope: rollback SQL, new rollback test and append-only evidence (three paths). Fixture cleanup here means temporary audio; retain project/job/account rows until their separately authorized cleanup-safe teardown.

NOT RUN: all SQL (including catalog queries, migration apply and rollback), the production smoke checklist, real transcription/provider/Auth/Storage/cron calls, servers/browsers/Playwright, deployment and push. No Supabase CLI or env-file read was used in this follow-up. Rollback runtime behavior and 15-minute production outcomes remain unproven by these static tests.


## F1 apply attempt 1

2026-10-29, Asia/Colombo. Owner-reported first application failed and rolled back: **ERROR 55000: record "c" is not assigned yet**, inline_code_block line 4 at IF. The agent did not independently inspect hosted state. Because the migration was never applied, the owner explicitly authorized its narrow correction. In `DO $final_catalog_checks$`, the declared record `c` shadowed the `pg_class c` SQL aliases in the first EXISTS clauses before the record's later SELECT INTO assignment.

Fix: in `supabase/migrations/20261029035714_phase5_stage_f_project_deletion.sql`, change only lines **1662, 1686, 1688-1690, 1692 and 1694**: record declaration/INTO/record fields `c` -> `idx`. SQL aliases `c` at 1664-1668 stay unchanged. No check is removed, weakened, reordered or otherwise rewritten. These seven lines are the migration's entire diff.

### Name scan findings and safe cases

- **Only real finding:** migration final_catalog_checks, declaration at 1662 and SQL aliases at 1664/1667; dereferences before assignment at 1665-1668 caused the reported error. Assignment is at 1686. This is fixed by the rename above.
- No further same-block variable/record vs SQL-alias collision, ambiguous bare RETURNS TABLE/OUT reference, or declared-variable vs unqualified column collision was found after reviewing every block/body below. SQL aliases in INSERT/UPDATE as well as FROM/JOIN were reviewed; variable expressions, SQL target lists, qualified record fields, literal strings and aliases in separate scopes are distinguished from column-reference ambiguities.
- Important safe lookalikes: migration `constraints` at 180-196 has SQL alias c but **no declared c**; `constraint_marker` at 198-207 declares c but its SELECT at 201 has **no SQL c alias** and assigns the record before 203-205 dereference it. No gratuitous rename was made there.
- Delete request at 231-307 uses p/j as assigned row variables and x/d/c/s as SQL aliases. Its bare state/purge_after at 266 are INSERT target column names, not ambiguous expressions. Purge at 332-387 assigns OUT project_id/outcome at 348-351 as PL/pgSQL lvalues; SQL project_id references are qualified. These are safe and unchanged.
- Cleanup claim function at 1299-1342 returns cleanup_job_id/audio_path_to_delete/claim_token/cleanup_attempt_count; its RETURNING expressions at 1337-1340 are tj-qualified. Rollback SQL-language equivalent at 968-1008 is likewise qualified. Cleanup-expiry and transcription functions use OUT names only as deliberate PL assignments, with qualified SQL expressions or distinct prefixed argument/local names. The scan found no explicit OUT/INOUT declarations beyond the existing RETURNS TABLE forms; the regression test also covers explicit OUT syntax with a synthetic example.
- Scalar locals (including normalized/copy_title, v_* locals, cap, t, barrier/upload_window/jobs, q and table_name) do not shadow bare SQL column reads in their respective scopes. For example table_name in statement_triggers is a FOREACH/format argument, not a SELECT column, and expected_columns in final_catalog_checks is an assigned PL array value compared with the loop record. Record fields are qualified and records assigned before their legitimate uses. SQL-function wrappers contain no PL DECLARE scope.
- `supabase/verification/phase5_stage_f_readonly.sql:1-152` is one plain WITH/SELECT query with **no DO block, PL declaration, function body or OUT parameter scope**. Reused SQL aliases/CTE field names there are not PL variable collisions. Its complete contents remain unchanged.

The following inventories account for all **8 DO blocks + 35 function/trigger bodies** in the migration and **4 DO blocks + 21 restored bodies** in the rollback. Every listed object is safe after the one DO fix; there are no unreported body fixes. Empty declarations/output lists are shown as `-`. All line ranges are from the current files and include function headers.

<details>
<summary>Complete checked-object inventory with line ranges</summary>

**Migration:** `supabase/migrations/20261029035714_phase5_stage_f_project_deletion.sql`

| DO tag | Lines | Declared variables |
| --- | --- | --- |
| `$preflight$` | 9-137 | e, p, role_oid, q |
| `$table_marker$` | 169-176 | - |
| `$constraints$` | 180-196 | - |
| `$constraint_marker$` | 198-207 | c |
| `$statement_triggers$` | 1597-1605 | table_name |
| `$policy_markers$` | 1652-1659 | p |
| `$final_catalog_checks$` | 1661-1698 | idx, i, expected_columns |
| `$final_functions$` | 1700-1762 | e, p |

| Function / trigger function | Lines | Declared variables | RETURNS TABLE names |
| --- | --- | --- | --- |
| `project_private.deletion_gate` | 212-217 | - | - |
| `project_private.deletion_statement_gate` | 218-224 | - | - |
| `project_private.deletion_capability_margin_seconds` | 226-229 | - | - |
| `project_private.delete_owned_project` | 231-307 | owner_uid, p, j, receipt, t, barrier, five, upload_window, jobs | state, revision, purge_after |
| `public.delete_owned_project` | 308-312 | - | state, revision, purge_after |
| `project_private.project_deletion_status` | 314-323 | - | state, revision, purge_after |
| `public.project_deletion_status` | 324-328 | - | state, revision, purge_after |
| `project_private.purge_deleted_projects` | 332-387 | d, t | project_id, outcome |
| `public.purge_deleted_projects` | 388-393 | - | project_id, outcome |
| `project_private.project_deletion_ops` | 395-412 | - | - |
| `public.project_deletion_ops` | 413-416 | - | - |
| `project_private.create_owned_project` | 418-437 | owner_uid, normalized | id, title, updated_at, version, status, source_metadata |
| `project_private.rename_owned_project` | 439-465 | owner_uid, existing, normalized | id, title, updated_at, version, status, source_metadata |
| `project_private.duplicate_owned_project` | 467-497 | owner_uid, source_row, copy_title | id, title, updated_at, version, status, source_metadata |
| `project_private.save_owned_project` | 499-516 | owner_uid, existing, retained_identity | revision, updated_at, changed |
| `project_private.save_owned_project_v2` | 518-633 | owner_uid, existing, normalized, document_keys, field_name, max_value | revision, updated_at, changed |
| `public.reserve_transcription_job` | 635-828 | v_now, v_config, v_existing, v_active, v_usage, v_capacity, v_job_id, v_path, v_attempts | outcome_code, reserved_job_id, reserved_project_id, reserved_audio_path, reserved_expected_audio_bytes, reserved_status, reserved_upload_deadline_at, reserved_expires_at, replayed |
| `public.reserve_transcription_media` | 830-866 | r, j | outcome_code, reserved_job_id, reserved_project_id, reserved_audio_path, reserved_expected_audio_bytes, reserved_status, reserved_upload_deadline_at, reserved_expires_at, replayed |
| `public.claim_transcription_job` | 868-940 | v_now, v_job, v_audio_ceiling, v_object_size, v_object_mime | outcome_code, claimed_audio_path, claimed_project_id, claimed_expected_audio_bytes, claimed_actual_audio_bytes, claimed_model, claimed_attempt_count, claimed_lease_expiry, persisted_result, persisted_metadata, persisted_cleanup_pending |
| `public.retry_transcription_job` | 942-1015 | v_now, v_job, v_audio_ceiling, v_object_size, v_object_mime | outcome_code, claimed_audio_path, claimed_project_id, claimed_expected_audio_bytes, claimed_actual_audio_bytes, claimed_model, claimed_attempt_count, claimed_lease_expiry |
| `public.complete_transcription_job` | 1017-1079 | v_now, v_job, v_token | outcome_code, cleanup_audio_path, cleanup_token, stored_result, stored_metadata |
| `public.fail_transcription_job` | 1081-1147 | v_now, v_job, v_config, v_retry_until, v_token, v_error | outcome_code, cleanup_audio_path, cleanup_token, retry_until |
| `public.acquire_transcription_slot` | 1149-1170 | j, cap | - |
| `public.release_transcription_slot` | 1172-1178 | - | - |
| `public.set_transcription_progress` | 1180-1188 | - | - |
| `public.cancel_transcription_job` | 1190-1217 | j, t | - |
| `public.reject_transcription_upload` | 1219-1233 | j | - |
| `public.cleanup_expired_jobs` | 1235-1297 | r | cleaned_job_id, audio_path_to_delete, previous_status |
| `public.claim_pending_storage_cleanup` | 1299-1342 | - | cleanup_job_id, audio_path_to_delete, claim_token, cleanup_attempt_count |
| `public.mark_storage_cleanup_succeeded` | 1344-1395 | v_reserved_bytes, v_already_released | - |
| `public.mark_storage_cleanup_failed` | 1397-1440 | v_error_code, v_updated | - |
| `public.recover_stale_leases` | 1442-1525 | v_recovered_count, v_now, v_config, v_retry_until, r | - |
| `project_private.guard_project_deletion` | 1527-1554 | - | - |
| `project_private.guard_job_deletion` | 1555-1583 | deleting | - |
| `project_private.guard_account_deletion` | 1584-1594 | - | - |

**Rollback:** `supabase/rollback/phase5_stage_f_f1_rollback.sql`

| DO tag | Lines | Declared variables |
| --- | --- | --- |
| `$requires_f1$` | 11-20 | - |
| `$rollback_preflight$` | 25-71 | e, p |
| `$retained_endpoint_preflight$` | 73-94 | e, p |
| `$verify_restored$` | 1223-1294 | e, p, q |

| Restored function | Lines | Declared variables | RETURNS TABLE names |
| --- | --- | --- | --- |
| `project_private.create_owned_project` | 97-115 | owner_uid, normalized | id, title, updated_at, version, status, source_metadata |
| `project_private.rename_owned_project` | 118-143 | owner_uid, existing, normalized | id, title, updated_at, version, status, source_metadata |
| `project_private.duplicate_owned_project` | 146-175 | owner_uid, source_row, copy_title | id, title, updated_at, version, status, source_metadata |
| `project_private.save_owned_project` | 178-194 | owner_uid, existing, retained_identity | revision, updated_at, changed |
| `project_private.save_owned_project_v2` | 197-311 | owner_uid, existing, normalized, document_keys, field_name, max_value | revision, updated_at, changed |
| `public.reserve_transcription_job` | 314-504 | v_now, v_config, v_existing, v_active, v_usage, v_capacity, v_job_id, v_path, v_attempts | outcome_code, reserved_job_id, reserved_project_id, reserved_audio_path, reserved_expected_audio_bytes, reserved_status, reserved_upload_deadline_at, reserved_expires_at, replayed |
| `public.reserve_transcription_media` | 507-542 | r, j | outcome_code, reserved_job_id, reserved_project_id, reserved_audio_path, reserved_expected_audio_bytes, reserved_status, reserved_upload_deadline_at, reserved_expires_at, replayed |
| `public.claim_transcription_job` | 545-617 | v_now, v_job, v_audio_ceiling, v_object_size, v_object_mime | outcome_code, claimed_audio_path, claimed_project_id, claimed_expected_audio_bytes, claimed_actual_audio_bytes, claimed_model, claimed_attempt_count, claimed_lease_expiry, persisted_result, persisted_metadata, persisted_cleanup_pending |
| `public.retry_transcription_job` | 620-693 | v_now, v_job, v_audio_ceiling, v_object_size, v_object_mime | outcome_code, claimed_audio_path, claimed_project_id, claimed_expected_audio_bytes, claimed_actual_audio_bytes, claimed_model, claimed_attempt_count, claimed_lease_expiry |
| `public.complete_transcription_job` | 696-756 | v_now, v_job, v_token | outcome_code, cleanup_audio_path, cleanup_token, stored_result, stored_metadata |
| `public.fail_transcription_job` | 759-823 | v_now, v_job, v_config, v_retry_until, v_token, v_error | outcome_code, cleanup_audio_path, cleanup_token, retry_until |
| `public.acquire_transcription_slot` | 826-845 | j, cap | - |
| `public.release_transcription_slot` | 848-851 | - | - |
| `public.set_transcription_progress` | 854-861 | - | - |
| `public.cancel_transcription_job` | 864-888 | j, t | - |
| `public.reject_transcription_upload` | 891-902 | j | - |
| `public.cleanup_expired_jobs` | 905-965 | r | cleaned_job_id, audio_path_to_delete, previous_status |
| `public.claim_pending_storage_cleanup` | 968-1008 | - | cleanup_job_id, audio_path_to_delete, claim_token, cleanup_attempt_count |
| `public.mark_storage_cleanup_succeeded` | 1011-1059 | v_reserved_bytes, v_already_released | - |
| `public.mark_storage_cleanup_failed` | 1062-1105 | v_error_code, v_updated | - |
| `public.recover_stale_leases` | 1108-1189 | v_recovered_count, v_now, v_config, v_retry_until, r | - |

</details>

### Static guard and exact hash evidence

New `lib/security/phase5PlpgsqlNames.test.ts` lexically scans the three SQL files' DO/function/trigger bodies for declared/input/output variable vs FROM/JOIN alias overlap and unqualified RETURNS TABLE/OUT names. It has negative fixtures reproducing the original error, derived/AS/LATERAL alias clashes, bare SQL output reads and explicit OUT syntax, and positive fixtures for distinct record names, qualified fields, PL assignments, unambiguous INSERT/SET targets and output labels. Strings/comments are masked with line offsets preserved; inventory assertions prevent empty extraction passing. This is a deliberately conservative static guard, not a PostgreSQL parser or a proof about arbitrary dynamic SQL. The dynamic statements in these files only build reviewed DDL/comments with identifiers/record fields and were manually checked.

The rollback test's protectedF1Files migration SHA-256 was intentionally updated **only because this owner-approved, never-applied migration's DO block changed**:

- Old normalized-LF SHA-256: `d0b98e26fbeff434351d336400756ba4ca0884b2e6de75b80ae33b6cb55b46d8`.
- New normalized-LF SHA-256: `24a1a621437a1201376c4e18ff44bb11893bb3d585dffc342d74d2cd7f7ae558`.
- Verification SHA-256 pin remains `d73ea67c780b9e28f7fdf8dad4f5efde75c3b1c6ee53b1689900edfb11f3a0c1`; verification SQL is unchanged. Rollback SQL is also byte-for-byte unchanged.

All **35 migration function-body MD5s** and **21 rollback function-body MD5s** were captured before editing and compared after the fix using exactly md5(replace(prosrc, E'\r\n', E'\n')) semantics (UTF-8 body bytes between dollar delimiters, CRLF normalized to LF). All match. Therefore the old/new function hash lists in the F1 preflight, final checks, owner pre-check, verification and rollback remain valid and were **not edited**. This correction affects an anonymous DO block, not a named/catalog RPC function body. Earlier evidence remains historical and unchanged.

Verification counts and final scope checks are appended below. SQL execution, hosted reapply, rollback execution, live smoke, server/browser and push remain NOT RUN. The owner's failure is evidence that prior static-only checks did not prove SQL runtime validity; the new static guard catches this class, not all PostgreSQL errors.

Apply-attempt-1 fix verification: typecheck and lint PASS. Targeted name-scan/F1/rollback contracts plus all four unchanged guards: 7 files / 125 passed. Full env-safe Vitest: 181 files passed / 6 skipped (187), 2,638 passed / 54 skipped / zero failures (2,693 reported total), 94.03s; delta +10 passing, zero deleted tests and zero skip change. RUN_ opt-ins were stripped, envDir:false and maxWorkers:2 used throughout. git diff --check and staged whitespace/scope checks PASS. Only the seven DO-block lines, the explicitly authorized migration SHA pin, the new lexical test, and this append-only evidence are changed. All 35 migration / 21 rollback named-function body hashes remain identical; verification and rollback SQL are untouched. No SQL execution, reapply, rollback, server/browser, live suite, deployment or push occurred. Owner-run runtime revalidation remains required.


## Stage 5F F2

### Authority, scope and current verification boundary

F1 application and hosted verification are owner-reported, not independently checked here. The F2 starting tree at 4b3ab7c was clean. Offline only: no env file manually read, SQL executed, CLI against a project, live suite, deployment, Edge deployment, scheduling, email or push. Dashboard Delete remains disabled (`components/projects/ProjectCard.tsx:71-72`); no UI, tracked PNG, F1 migration, verification, rollback or protected digest changed. Retention pruning remains out of scope for all 5F; 12-month usage retention is policy documentation only.

Declared API scope: new `lib/projects/projectDeletion.ts`, `projectDeletionServer.ts` and their tests; existing `lib/projects/projectState.ts`, `projectHttp.ts`, `projectPersistenceClient.ts` and its test; existing `app/api/projects/[projectId]/route.ts` and test; new `app/api/projects/[projectId]/deletion/route.ts` and test. Owner subsequently approved `tests/phase5-route-protection.test.ts`. No edit was needed in the existing projectServer, projectPersistenceServer or projectAccessServer modules or their tests. Existing projectHttp/projectState tests run unchanged.

Reservation scope: `lib/transcription/reservation.ts` and test, `app/api/transcription/reservations/route.ts` and test. Worker scope: `supabase/functions/cleanup-expired-media/index.ts`, new `projectDeletionCleanup.ts` and its test; existing cleanup.ts/cleanup.test.ts are preserved and tested. Documentation: supabase/README.md and this append-only report. Planned commits remain (1) API/server/tests, (2) reservation fencing/tests, (3) worker/tests, (4) README/evidence. Commits are pending resolution of the browser fixture failure below; no additional test file is changed without owner approval.

### Final route and security contracts

DELETE `/api/projects/[projectId]` uses bounded JSON `{expectedRevision}`, the same transport as Rename, not a header (`app/api/projects/[projectId]/route.ts:34-51`). The shared projectBody enforces Origin/Fetch-Metadata, JSON content type, <=4096 bytes, exact allowed fields, duplicate and escaped-duplicate rejection; revision is an integer 1..2147483647. Session-authenticated public.delete_owned_project receives only ID and revision. The safe receipt is `{state,revision,purgeAfter}` with state deleting/deleted/purged. Deleting returns 202; deleted/purged returns 200. Same-request retries return the F1 durable receipt; no raw DELETE/cascade is issued. GET `/api/projects/[projectId]/deletion` uses the caller's session public.project_deletion_status, returns the same safe receipt or generic 404 (`deletion/route.ts:6-16`). No-store/private, CDN and Vercel CDN no-store headers cover success, validation, authentication and backend failure through projectHandler. No logging is introduced; raw exceptions, caption content, titles, paths and tokens are not returned by deletion errors.

| RPC failure | HTTP | Stable API errorCode | Retry contract |
| --- | --- | --- | --- |
| PROJECT_NOT_FOUND | 404 | PROJECT_NOT_FOUND | Missing/foreign indistinguishable |
| PROJECT_REVISION_CONFLICT | 409 | REVISION_CONFLICT | Refresh/reconcile before retry |
| PROJECT_VALIDATION | 400 | VALIDATION | Correct input |
| PROJECT_REVISION_OVERFLOW | 409 | PROJECT_REVISION_OVERFLOW | retryable:false |
| PROJECT_DELETE_JOB_LIMIT | 409 | PROJECT_DELETE_JOB_LIMIT | retryable:false; support required |
| PROJECT_DELETE_OWNER_DRIFT | 500 | PROJECT_DELETE_OWNER_DRIFT | retryable:false |
| PROJECT_DELETE_USAGE_DRIFT | 500 | PROJECT_DELETE_USAGE_DRIFT | retryable:false |
| PROJECT_DELETE_COMPLETION_DRIFT | 500 | PROJECT_DELETE_COMPLETION_DRIFT | retryable:false |
| Lock timeout, serialization/deadlock/cancellation, unknown/transient error | 503 | BACKEND_FAILURE | retryable:true; no provider diagnostic |
| No verified session | 401 | AUTH_REQUIRED | Reauthenticate |

Stale load/save/rename/Duplicate remain non-enumerating: F1 excludes deleting/purged rows or raises PROJECT_NOT_FOUND. Existing projectServer.ts:11-24 maps rename/Duplicate failures, projectPersistenceServer.ts:17-45,72-95 maps save failures and missing owned load, and projectAccessServer.ts:25-35 uses an owned RLS lookup. These implementations needed no changes. The persistence client explicitly names the existing `{kind:"not-found"}` transport as ProjectUnavailable (`projectPersistenceClient.ts:9-12,35`) rather than introducing a more revealing deleted-vs-foreign signal. Four new cases assert load/save map missing/foreign/deleting/purged identically. List/dashboard/Duplicate DTO projections remain unchanged and contain no deletion internals. UI-specific recovery is F3.

### Route inventory and method coverage (owner-approved amendment)

The existing recursive inventory discovers every app/api/**/route.ts; the project-route branch asserts `return projectHandler`, factory-backed exports and `withVerifiedUser<C>(handler, verify)` / `await verified(request, context)` in the shared guard. The new deletion route follows this exact branch, with an explicit inventory membership assertion. Count is now 15. The branch now also scans EVERY GET/POST/PATCH/PUT/DELETE export and requires a factory call, so DELETE on the existing PATCH route cannot hide behind PATCH's match. Existing assertions remain; no test was deleted.

The prior file tested generic verified-user no-store behavior, guarded document headers and Duplicate anonymous rejection, but did not enumerate Origin cases for every project mutation. A new common runtime matrix strengthens coverage for existing PATCH/POST and new DELETE/GET. All four test verified and anonymous paths, no DAL call on anonymous, and every PROJECT_HEADERS value. PATCH/POST/DELETE share the same Origin/Fetch-Metadata cases: absent metadata rejected, absent Origin + same-origin accepted, null Origin + same-origin accepted, null alone rejected, mismatched Origin rejected even with same-origin, matching Origin + cross-site rejected. GET has no mutation and does not require CSRF metadata. Its separate route tests cover malformed/missing/foreign/no-receipt IDs and unexpected errors.

### Upload capability fence

The reservation transaction and external Storage mint stay separate. Mandatory uploadStillAllowed runs AFTER the mint and immediately before disclosure (`reservation.ts:31-33,212-220`). The trusted adapter rechecks project ID + owner with deletion_requested_at IS NULL, then job ID + project ID + owner, reserved/uploading status and an unexpired upload deadline (`reservations/route.ts:28-38`). Missing/deleting/cancelled/expired returns generic 404 without the token/path; query uncertainty or throws returns safe 503 UPLOAD_TOKEN_UNAVAILABLE. Tests cover sequencing, identity binding, each denial and query failure; existing reservation tests remain.

This cannot atomically prevent deletion after the final check, revoke previously disclosed tokens, or bound an arbitrarily delayed external mint. F1's five-minute extra barrier is still an assumption, not a measured guarantee. Provider token lifetime, late completion and server/provider clock behavior need the owner-run race test; no claim that offline tests prove capability expiry or object-byte absence.

### Worker sequence and truthfulness

1. Existing expiry -> cleanup claim -> awaited Storage remove -> success/failure acknowledgement cycle is retained (index.ts:104-165).
2. finishCleanupRun awaits that pass, then captures Date.now() AFTER every removal/acknowledgement settles (projectDeletionCleanup.ts:94-103).
3. Read project_deletion_ops.sample_ids, validate/deduplicate <=100 UUIDs, and service-read due project tombstones at the captured time (index.ts:168-182).
4. At most four purge RPCs of 25 IDs pass that unchanged completion timestamp; future/local backwards-clock values fail closed. Missing/locked outcomes are skipped, BARRIER_PENDING waits, INVARIANT_BLOCKED reports partial failure. F1 invariant checks remain the final purge gate. Batch-limited unfinished work is not described as purged.
5. Write bounded counters/stable codes to history, report purge/Storage partial failure with success:false/503, and report history error/throw as CLEANUP_HISTORY_WRITE_FAILED/503 while preserving prior success counts in the response. Early expiry/claim failure returns 500 and history_recorded truthfully. No raw exception/title/path/token is logged or stored.

Tests use injected mocked cleanup/Storage, ops, due-query, purge and history adapters: deferred Storage completion ordering, exact completion timestamp, 4x25 batching, future/backwards clock rejection, barrier/invariant/skipped outcomes, malformed acknowledgements, preserving an earlier successful batch, partial Storage results and history false/throw. Existing cleanup tests remain unchanged. TypeScript typechecks the extracted worker logic; the Edge index is excluded by the existing tsconfig and is lint-parsed, not Deno-deployed or production-runtime-proven. Database clock skew can cause safe RPC rejection; offline local clock checks cannot prove platform clock agreement. A failed history write cannot reliably persist its own failure to that unavailable table; operators must check the invocation response/platform health, not only history rows.

README's checked owner/backup query calls project_deletion_ops and measures deletion delay against purge_after, not requested_at: delayed requires overdue_barrier > 0 with a deleting project more than 2 hours past purge_after; critical means more than 24 hours past purge_after. overdue_barrier > 0 alone is not an alert. blocked > 0 and five repeated purge failures (failure_count >= 5) each mean investigate. Request-age over_two_hours/over_24_hours fields in the unchanged ops DTO are diagnostics, not alert thresholds. Projects with jobs normally wait through the upload-slot barrier (over two hours at the repository default) plus the five-minute margin without a delay alert; zero-job projects normally purge on the next hourly worker run, subject to batching, invariants and worker success. Heartbeat thresholds stay separate and unchanged. Privileged read-only ledger queries provide aged overdue-barrier and five-failure project/job counts. It is authored, NOT RUN; private ledger grants remain unchanged. Name owner/backup before release. No new notification sender exists. Delivered email alerts remain an OPEN release gate.

### Live fixture impact (audited; NOT RUN or edited)

- tests/platform-spike.test.ts:136-139,378,431,638,1006: direct job/project deletion and auth-user cascade require prior cleanup-safe reconciliation/purge; old seeded accounting cannot be discarded.
- tests/reservation-live.test.ts:105-113,215-217: direct job/usage/project teardown and auth-user cascade need safe order and completed capability barrier.
- tests/transcription-executor-live.test.ts:116-118,167-169: same raw teardown issue.
- tests/transcription-executor-gate.spec.ts:766,773: direct project delete and user cascade can be refused.
- tests/tenant-isolation.test.ts:110-115: trusted project/account teardown can be refused; browser DELETE denial assertions remain valid.
- tests/auth-live.spec.ts:65,67 and tests/caption-presets-live.test.ts:89,93: account removal can be refused if unfinished project/job/receipt state remains. Preset-only deletes at caption-presets-live.test.ts:88,92,112,143 have no project relation and are not newly blocked solely by F1.

No guard bypass, raw fixture teardown workaround, live fixture edit or live test run is included.

### Offline results and open browser fixture issue

Typecheck and lint PASS. Final full env-safe Vitest: 185 files passed / 6 skipped (191), 2,741 passed / 54 skipped / zero failures (2,796 runner-reported total), 74.24s. Delta from 2,638 passed / 54 skipped at 4b3ab7c: +103 passing tests, zero deleted tests and unchanged skips. Targeted project/reservation/worker/boundary + four guards: 26 files / 668 passing. Every Vitest invocation stripped RUN_ opt-ins, envDir:false, maxWorkers:2. Initial full run before the allowlist addition failed only the route-count assertion (2,714 passed / 54 skipped / one failed). During the approved test extension, an over-broad mock type caused typecheck failure and a README text rewrite triggered the encoding guard; mock typing was corrected, README's pre-F2 bytes restored exactly, and guards passed unchanged. No retries or loosened assertions were introduced.

Mocked Playwright command: `npx playwright test tests/projects.spec.ts tests/project-persistence.spec.ts tests/project-persistence-2b2.spec.ts tests/transcription-flow.spec.ts --workers=1 --reporter=line` (RUN_ variables removed). Ports 3000/3100/54329 were free before starting. Result: 36 passed, 4 failed, 2.7m; projects 17/17, persistence 10/10 and persistence-2b2 9/9 passed. The four transcription-flow failures are: resumed waiting/retrying/cancel (line 10), VIDEO_TOO_LONG (line 35), VIDEO_TOO_LARGE (line 35), WAV transcription flow (line 45). All render Page not found before F2 reservation fencing executes. The spec's PROJECT_ID at line 6 ends 111111111111, while the unchanged stub's seedProjects at lines 77-80 uses IDs ending 000000000001/000000000002; the spec has no owned-project fixture setup. This is an existing source mismatch, not established as a runtime regression against a separate HEAD checkout. No test or fixture is changed to hide it; a narrow additional allowlist approval is needed to initialize the existing empty owned-project fixture and use its ID. No commits are made while that required check remains unresolved.

No visual suite or snapshot update was run; no tracked image changed. Playwright emitted a Next destination-stream warning during otherwise passing persistence tests; recorded as a development-run warning, not a live readiness claim.

### Owner-run proof steps and release limits

After source review: (1) owner deploys the reviewed Edge function, (2) owner issues a session-authenticated console DELETE on a throwaway owned project with its current expected revision and verifies hiding/stale-write rejection/idempotent receipt/status, (3) owner observes post-barrier Storage deletion acknowledgement, exact accounting and a purged receipt with no residual objects/jobs/slots, (4) owner runs signed-upload expiry/delayed-mint/upload-completion races against the real provider and establishes a sufficient barrier before enabling Delete. Also prove hosted grants/RLS/non-enumeration, lock contention, real cookie/Origin/proxy behavior, cron/Vault/heartbeat and failure/history-write handling. Ops checks and an enabled cron entry do not prove delivered alerts or an elapsed-hour SLO.

NOT RUN: SQL execution/catalog verification/migration apply/rollback; Supabase CLI against projects; real Auth/Storage/provider/transcription/email; live fixtures/suites; Deno/hosted Edge invocation/deployment; cron scheduling; retention pruning; visual suites/snapshot updates; deployment and push. Nothing was applied or deployed, including the Edge function. Delete remains disabled.

### Exact route-protection test diff (owner-requested)

The following is the exact zero-context diff (`git diff --unified=0 4b3ab7c -- tests/phase5-route-protection.test.ts`); unchanged assertions are retained. Zero context avoids trailing spaces on blank context lines in this Markdown evidence.

```diff
diff --git a/tests/phase5-route-protection.test.ts b/tests/phase5-route-protection.test.ts
index 930df35..7d4eb5e 100644
--- a/tests/phase5-route-protection.test.ts
+++ b/tests/phase5-route-protection.test.ts
@@ -0,0 +1,5 @@
+import {
+  createProjectDelete,
+  createProjectPatch,
+} from "@/app/api/projects/[projectId]/route";
+import { createDeletionGet } from "@/app/api/projects/[projectId]/deletion/route";
@@ -123 +128,4 @@ describe("current API boundary contracts", () => {
-    expect(routes).toHaveLength(14);
+    expect(routes).toHaveLength(15);
+    expect(routes.map((file) => file.replaceAll("\\", "/"))).toContain(
+      "app/api/projects/[projectId]/deletion/route.ts",
+    );
@@ -142 +150 @@ describe("current API boundary contracts", () => {
-          /export const (?:GET|POST|PATCH) = create/,
+          /export const (?:GET|POST|PATCH|DELETE) = create/,
@@ -143,0 +152,7 @@ describe("current API boundary contracts", () => {
+        // Check every method, including DELETE alongside PATCH on one route.
+        for (const [, method] of source.matchAll(
+          /export const (GET|POST|PATCH|PUT|DELETE)\s*=/g,
+        ))
+          expect(source, `${file}:${method}`).toMatch(
+            new RegExp(`export const ${method} = create\\w+\\(\\)`),
+          );
@@ -236,0 +252,119 @@ it("Duplicate denies anon before touching the DAL and adds no-store headers", as
+
+// The same runtime matrix covers existing mutations and both F2 methods.
+const projectMethods = ["PATCH", "POST", "DELETE", "GET"] as const;
+const boundaryWork = () =>
+  vi.fn(async () => ({
+    state: "deleting" as const,
+    revision: 2,
+    purgeAfter: "2026-10-29T10:00:00Z",
+    id: projectId,
+    title: "Title",
+    updatedAt: "2026-10-29T10:00:00Z",
+    status: "draft" as const,
+    source: {},
+  }));
+function projectBoundary(
+  method: (typeof projectMethods)[number],
+  work: ReturnType<typeof boundaryWork>,
+) {
+  if (method === "GET")
+    return createDeletionGet({ status: work, remove: vi.fn() });
+  if (method === "DELETE")
+    return createProjectDelete({ remove: work, status: vi.fn() });
+  if (method === "POST") return createProjectDuplicate({ duplicate: work });
+  return createProjectPatch({ rename: work, create: vi.fn(), list: vi.fn() });
+}
+function boundaryRequest(
+  method: (typeof projectMethods)[number],
+  headers: Record<string, string>,
+) {
+  return new Request(
+    `https://offline.invalid/api/projects/${projectId}${method === "GET" ? "/deletion" : method === "POST" ? "/duplicate" : ""}`,
+    {
+      method,
+      headers: { "Content-Type": "application/json", ...headers },
+      ...(method === "GET"
+        ? {}
+        : {
+            body: JSON.stringify(
+              method === "POST"
+                ? {}
+                : method === "PATCH"
+                  ? { expectedRevision: 1, title: "Title" }
+                  : { expectedRevision: 1 },
+            ),
+          }),
+    },
+  );
+}
+describe.each(projectMethods)("project %s boundary", (method) => {
+  const context = () => ({ params: Promise.resolve({ projectId }) });
+  const headers = (response: Response) => {
+    for (const [name, value] of Object.entries(PROJECT_HEADERS))
+      expect(response.headers.get(name)).toBe(value);
+  };
+  it.each([true, false])(
+    "requires auth and no-store (authenticated=%s)",
+    async (authenticated) => {
+      if (!authenticated)
+        vi.mocked(requireVerifiedUser).mockRejectedValue(
+          new AuthenticationRequiredError(),
+        );
+      const work = vi.fn().mockResolvedValue({
+        state: "deleting",
+        revision: 2,
+        purgeAfter: "2026-10-29T10:00:00Z",
+      });
+      const response = await projectBoundary(method, work)(
+        boundaryRequest(method, { Origin: "https://offline.invalid" }),
+        context(),
+      );
+      expect(response.status).toBe(
+        authenticated
+          ? method === "DELETE"
+            ? 202
+            : method === "POST"
+              ? 201
+              : 200
+          : 401,
+      );
+      headers(response);
+      expect(work).toHaveBeenCalledTimes(authenticated ? 1 : 0);
+    },
+  );
+  if (method !== "GET")
+    it.each([
+      [{}, 400],
+      [{ "Sec-Fetch-Site": "same-origin" }, 200],
+      [{ Origin: "null", "Sec-Fetch-Site": "same-origin" }, 200],
+      [{ Origin: "null" }, 400],
+      [
+        { Origin: "https://foreign.invalid", "Sec-Fetch-Site": "same-origin" },
+        400,
+      ],
+      [
+        { Origin: "https://offline.invalid", "Sec-Fetch-Site": "cross-site" },
+        400,
+      ],
+    ] as const)(
+      "enforces mutation Origin/Fetch-Metadata %#",
+      async (metadata, status) => {
+        const work = boundaryWork();
+        const response = await projectBoundary(method, work)(
+          boundaryRequest(method, metadata),
+          context(),
+        );
+        expect(response.status).toBe(
+          status === 400
+            ? 400
+            : method === "DELETE"
+              ? 202
+              : method === "POST"
+                ? 201
+                : 200,
+        );
+        headers(response);
+        expect(work).toHaveBeenCalledTimes(status === 400 ? 0 : 1);
+      },
+    );
+});
```


### Approved transcription fixture correction and unchanged application behavior

Owner added only tests/transcription-flow.spec.ts for empty owned-project fixture initialization and its ID, with every existing assertion/timeout/expectation preserved. No F2 edit made an unseeded ID start returning not found: app/editor/page.tsx:28-35 and lib/projects/projectPersistenceServer.ts:36-45 are unchanged from 4b3ab7c, as are the other project DALs, stub, EditorClient and source reconnect coordinator. The existing owned lookup returns PROJECT_NOT_FOUND when no row matches id and owner; the page invokes notFound. Nonexistent/foreign IDs followed that path before F2, while existing owned rows use exactly the same load implementation now. The previously passing projects/persistence suites exercise seeded owned rows. This source identity check does not claim a separate hosted or baseline-checkout runtime test.

The exact allowed spec change is below: reuse PERSISTENCE_ID, initialize setPersistenceFixture(request,"empty") before each of its four tests. Reversing exactly those additions and the ID substitution reproduces the pre-F2 spec byte-for-byte after CRLF normalization. Thus no assertion, timeout, expectation or other test body changed; no other spec was edited preemptively.

```diff
diff --git a/tests/transcription-flow.spec.ts b/tests/transcription-flow.spec.ts
index 4d97d21..d2ae7a8 100644
--- a/tests/transcription-flow.spec.ts
+++ b/tests/transcription-flow.spec.ts
@@ -4,0 +5 @@ import { signInForTest } from "./helpers/auth";
+import { PERSISTENCE_ID, setPersistenceFixture } from "./support/project-persistence-fixtures";
@@ -6 +7 @@ import { signInForTest } from "./helpers/auth";
-const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
+const PROJECT_ID = PERSISTENCE_ID;
@@ -9,0 +11,4 @@ const fixturePath = path.resolve(process.cwd(), "tests/fixtures/sample.mp4");
+test.beforeEach(async ({ request }) => {
+  await setPersistenceFixture(request, "empty");
+});
+
```

The first isolated four-test rerun after fixture correction returned 3 passed / 1 failed (18.2s). The remaining WAV-flow test at tests/transcription-flow.spec.ts:50 fails its existing Transcribe Video enabled expectation at line 112: the owned editor now loads, but file selection enters the pre-existing 5E source confirmation flow. EditorClient.tsx:508-509 dispatches owned file selection to reconnect.coordinator.pick; sourceReconnect.ts:104-109 publishes a comparison instead of attaching an unverified source; acceptance requires confirm at lines 114-118. These files and this behavior are unchanged from the F2 starting commit. No source confirmation click, expectation change, timeout increase or bypass was added because the permission is limited to fixture setup/ID. The owner's final instruction permits reporting 40/40 OR exactly which tests fail; this remaining flow is reported openly rather than silently expanding scope. The full four-spec run and final gates are recorded below once complete. No other spec has been changed.


### F2 final verification, scope and disposition

The owner-approved fixture correction was limited to setup plus ID. Isolated transcription rerun: 3 passed / 1 failed (18.2s). Full mocked rerun of projects.spec.ts, project-persistence.spec.ts, project-persistence-2b2.spec.ts and transcription-flow.spec.ts, one worker, no retries or snapshot update flags: **39 passed / 1 failed (2.3m)**. Projects 17/17, persistence 10/10, persistence-2b2 9/9, transcription 3/4. Exact remaining failure: `tests/transcription-flow.spec.ts:50` / `Transcribe decodes stereo audio to 16 kHz mono WAV and completes through mocked routes`, `toBeEnabled` at line 112 after file selection. It no longer fails project loading; the unchanged 5E confirmation requirement described above leaves Transcribe Video disabled. That expectation, its five-second default wait, all other assertions and the 30-second completion expectation are unchanged. No other spec failed or was edited. The mocked browser gate is **NOT fully passing**; this remaining flow needs separate approval to extend beyond fixture setup/ID. Per the owner's instruction to report 40/40 OR exactly which fail and finish commits, the implementation is committed with this failure disclosed, not marked as green.

Final typecheck and lint PASS after the spec edit. Targeted project/reservation/worker/boundary plus guards rerun: **26 files / 668 passed**. Worker and four unchanged repository guards rerun after staging new worker paths: **6 files / 34 passed**. The full env-safe Vitest run recorded above remains **2,741 passed / 54 skipped / zero failed**, delta **+103 passing**, zero deleted and unchanged skips. Subsequent edits are the browser-spec fixture setup/ID, formatting of the new test helper, and append-only documentation; no production logic changed after that passing full run. No automatic retry, loosened assertion, updated timeout or adjusted count is used to hide either browser failure or the initial guard/type issues.

The exact diffs embedded above were checked against `git diff --unified=0 4b3ab7c -- <file>` after their commits. The evidence pre-F2 prefix is preserved, and README pre-F2 bytes are preserved. F1 migration/verification/rollback normalized contents and protected pins remain unchanged; no function body or hash list changed. Whitespace checks PASS. No tracked PNG changed. Test servers exited and ports 3000/3100/54329 were confirmed clear after the full browser run. No env file was manually opened/read/printed.

Commits: (1) **ef31ad0** API/server/contracts + tests; (2) **3672a6f** reservation fencing/tests and the explicitly approved transcription fixture correction; (3) **4b4149a** worker/tests; (4) this separate evidence/README commit. No push. Exact actual scope is **23 files**, all within the declared scope plus the two owner-approved test additions; optional existing project DALs, their tests and cleanup.ts/cleanup.test.ts required no edit. No extra source, spec, config, UI, live suite or image was touched.

Actual paths by commit:

Commit 1:

- `lib/projects/projectDeletion.ts`
- `lib/projects/projectDeletion.test.ts`
- `lib/projects/projectDeletionServer.ts`
- `lib/projects/projectDeletionServer.test.ts`
- `lib/projects/projectState.ts`
- `lib/projects/projectHttp.ts`
- `lib/projects/projectPersistenceClient.ts`
- `lib/projects/projectPersistenceClient.test.ts`
- `app/api/projects/[projectId]/route.ts`
- `app/api/projects/[projectId]/route.test.ts`
- `app/api/projects/[projectId]/deletion/route.ts`
- `app/api/projects/[projectId]/deletion/route.test.ts`
- `tests/phase5-route-protection.test.ts`

Commit 2:

- `lib/transcription/reservation.ts`
- `lib/transcription/reservation.test.ts`
- `app/api/transcription/reservations/route.ts`
- `app/api/transcription/reservations/route.test.ts`
- `tests/transcription-flow.spec.ts`

Commit 3:

- `supabase/functions/cleanup-expired-media/index.ts`
- `supabase/functions/cleanup-expired-media/projectDeletionCleanup.ts`
- `supabase/functions/cleanup-expired-media/projectDeletionCleanup.test.ts`

Commit 4:

- `supabase/README.md`
- `Test/evidence/phase5_stageF.md`

Remaining proof: the disabled Transcribe Video mocked flow above; real provider capability expiry/delayed mint/completion and sufficient five-minute margin; hosted session/RLS/grants/non-enumeration, locks/concurrency/accounting, object-byte absence, Edge runtime, existing cron/Vault and heartbeat/history-failure behavior. Delivered email alerts remain an open release gate; no sender is added. F1 applied/verified status is owner-supplied only. Dashboard Delete stays disabled. Nothing was deployed or applied, including the Edge function; no SQL or live suite was run, no schedule was changed, and nothing was pushed. NOT RUN also includes visual suites/snapshot regeneration, retention pruning, live Auth/Storage/provider/email and production/hosted smoke proof.


### F2 follow-up: source confirmation and purge-relative ops thresholds

Starting tree at 52f416e was clean. Exactly three paths are in scope: tests/transcription-flow.spec.ts, supabase/README.md and the F2 section of this report. The only test change is the existing 5E Use this file anyway click after local-file selection and before the existing Transcribe Video enabled assertion, matching the established source-reconnect spec interaction. Removing that single added line reproduces the prior spec exactly after CRLF normalization: no assertion, expectation or timeout changed, no coverage was deleted and no other spec was edited. Isolated transcription rerun: **4/4 passed (19.4s)**, with no retries or snapshot updates. This resolves the previously reported source-confirmation omission; no application behavior changed.

Deletion-delay guidance and the README's owner-run checked query now use purge_after rather than requested_at. Delayed means overdue_barrier > 0 with a deleting project >2 hours past purge_after; critical means >24 hours past purge_after. An overdue_barrier count alone or >2 hours since request is not an alert. The unchanged deployed ops fields over_two_hours/over_24_hours are request-age diagnostics and must not be used for these alert thresholds. The documented query derives aged overdue counts from the privileged read-only deletion ledger. blocked > 0 and five repeated purge failures (failure_count >= 5) each mean investigate. Projects with jobs normally wait through their upload-slot barrier (over two hours at the repository default) plus five minutes without a delay alert; zero-job projects normally purge on the next hourly worker run, subject to batches, invariants and successful execution. Worker heartbeat thresholds remain separate and unchanged. No deployed SQL, function body, worker code, grant, schedule or alert sender changed; the Markdown query was authored, not executed. No test pins this documentation text; the existing F1 ops-key assertion pins unchanged SQL fields and was preserved.

Exact spec diff (zero context):

```diff
diff --git a/tests/transcription-flow.spec.ts b/tests/transcription-flow.spec.ts
index d2ae7a8..7bc8f6f 100644
--- a/tests/transcription-flow.spec.ts
+++ b/tests/transcription-flow.spec.ts
@@ -111,0 +112 @@ test("Transcribe decodes stereo audio to 16 kHz mono WAV and completes through m
+  await page.getByRole("button", { name: "Use this file anyway", exact: true }).click();
```

Exact README diff (zero context; documentation only):

```diff
diff --git a/supabase/README.md b/supabase/README.md
index 7ee2b85..d128737 100644
--- a/supabase/README.md
+++ b/supabase/README.md
@@ -714 +714 @@ Safe history now records bounded purge counters alongside Storage counters; no p
-Owner and designated backup: run the following read-only query daily, during rollout, and during incidents in the privileged SQL editor. Assign named operators before release. It calls the service-only ops wrapper and uses owner-only ledger access solely for the five-failure threshold (the ops DTO does not expose failure counts). Do not grant that ledger to service_role or browsers. Query authored only; NOT RUN by this agent.
+Owner and designated backup: run the following read-only query daily, during rollout, and during incidents in the privileged SQL editor. Assign named operators before release. It calls the service-only ops wrapper and uses owner-only ledger access for purge-relative age and five-failure thresholds (the ops DTO does not expose aged overdue-barrier counts or failure counts). Do not grant that ledger to service_role or browsers. Query authored only; NOT RUN by this agent.
@@ -721,0 +722,4 @@ last_edge AS (
+), barrier_delays AS (
+  SELECT count(*) FILTER (WHERE d.purge_after < now()-interval '2 hours') AS delayed,
+    count(*) FILTER (WHERE d.purge_after < now()-interval '24 hours') AS critical
+  FROM project_private.project_deletions d WHERE d.state = 'deleting'
@@ -731,2 +735,4 @@ SELECT ops.report,
-  (ops.report->>'over_two_hours')::bigint > 0 AS deletion_delayed_2h,
-  (ops.report->>'over_24_hours')::bigint > 0 AS deletion_critical_24h,
+  (ops.report->>'overdue_barrier')::bigint > 0 AND barrier_delays.delayed > 0 AS deletion_delayed_2h,
+  barrier_delays.critical > 0 AS deletion_critical_24h,
+  (ops.report->>'blocked')::bigint > 0 AS blocked_investigate,
+  failures.five_failure_projects > 0 AS repeated_purge_failures_investigate,
@@ -738 +744 @@ SELECT ops.report,
-FROM ops CROSS JOIN failures CROSS JOIN storage_failures;
+FROM ops CROSS JOIN barrier_delays CROSS JOIN failures CROSS JOIN storage_failures;
@@ -741 +747,3 @@ FROM ops CROSS JOIN failures CROSS JOIN storage_failures;
-Expected: no owner/accounting anomalies or purged-with-project rows; no 2h delayed or 24h critical flags; no jobs/projects with five failures. Investigate failed/absent history and blocked invariants; never bypass guards or erase cleanup rows to make the report green. Existing storage-budget warning policy remains 80% warning / below 70% recovery. No quota change, pruning, scheduler or notification sender is introduced. **Delivered email alerts remain an open release gate.**
+Deletion-delay thresholds are measured against purge_after, not requested_at: delayed means overdue_barrier > 0 with at least one deleting project more than 2 hours past its purge_after; critical means more than 24 hours past purge_after. A positive overdue_barrier count alone is not an alert. The raw ops report's over_two_hours and over_24_hours are request-age diagnostics and must NOT drive these alerts. Projects with jobs normally remain deleting through their upload-slot barrier (over two hours at the repository default) plus the five-minute margin; that expected wait is not a deletion-delay alert. Projects with zero jobs are immediately eligible and normally purge on the next hourly worker run, subject to the bounded batch, invariants and successful worker execution. Heartbeat age is a separate worker-health check and is unchanged.
+
+Expected: no owner/accounting anomalies or purged-with-project rows; no purge-relative 2h delayed or 24h critical flags. blocked > 0 means investigate; five repeated purge failures (failure_count >= 5) means investigate, as do five Storage cleanup failures. Investigate failed/absent history and blocked invariants; never bypass guards or erase cleanup rows to make the report green. Existing storage-budget warning policy remains 80% warning / below 70% recovery. No quota change, pruning, scheduler or notification sender is introduced. **Delivered email alerts remain an open release gate.**
```

Follow-up verification: typecheck, lint and git diff --check PASS. Targeted project/reservation/worker/boundary plus all four guards: 26 files / 668 passed. Fresh full env-safe Vitest: 185 files passed / 6 skipped (191), 2,741 passed / 54 skipped / zero failures (2,796 runner-reported total), 64.07s; delta 0 passing / 0 skipped, zero deleted. RUN_ opt-ins removed, envDir:false, maxWorkers:2 throughout. Mocked Playwright: isolated transcription 4/4 (19.4s); complete four-spec group 40/40 (2.0m), one worker, no retries, no snapshot updates. Breakdown: projects 17, persistence 10, persistence-2b2 9, transcription 4. The former WAV-flow failure is resolved by the single source-confirmation click, with every assertion and timeout retained.

All servers exited; ports 3000/3100/54329 are clear. Exact scope: only this report's F2 section, the README's F2 section, and one line in tests/transcription-flow.spec.ts. No tracked PNG, SQL file, production code, guard, config, live fixture or other spec changed. Repo env files were not manually read. NOT RUN: SQL execution/application, live services/suites, hosted or Edge invocation/deployment, scheduling, visual suites/snapshot regeneration, email or push. The documented read-only query remains unexecuted; real provider/hosting/cron/alert-delivery proof remains open and dashboard Delete remains disabled. One local commit uses the owner-requested message.


## F3 - gated Delete UI, unavailable editor and local cleanup (offline)

### Scope and production gate

Starting HEAD: 29d6d58, clean working tree. The separate editor-layout work was already committed; there was no concurrent agent work. F1/F2 hosted completion is owner-supplied context, not a new live verification by this agent. `PROJECT_DELETE_ENABLED` in `lib/projects/projectDeleteFlag.ts` remains false. The dashboard therefore retains its existing disabled Delete button and explanation. Enabled UI tests pass a prop, or use the server-page override only when both the existing dev runner's `PLAYWRIGHT_TEST=1` and the child-only `PROJECT_DELETE_TEST_ENABLED=1` are present. Production activation requires a later owner-approved flag change.

The announced allowlist covered lib/projects deletion/transport/coordinator logic and tests; lib/media/sourceReconnect lifecycle and tests; app/projects/page.tsx; dashboard card/dialog/dashboard components and tests; editor persistence/reconnect hooks, EditorClient, save status and conflict recovery panel/tests; append-only dashboard-scoped app/styles.css; mocked deletion specs/fixture extensions and existing project/persistence spec assertions affected by integration; this evidence and supabase/README.md. A subsequent announced addition allowed optional initial-focus/disabled-dismissal props in components/ui/ModalDialog.tsx. New unavailable presentation extends the existing ProjectConflictPanel rather than duplicating recovery serialization. No SQL, API route, worker, auth, renderer/export, caption document model or tracked PNG changes are allowed or made.

### Behavior and outcome mapping

- Confirmation includes the current project title, permanent loss of captions/title/settings, no restore, transcription cancellation, the untouched local video file, background audio cleanup taking a few hours, and Duplicate/export advice. Cancel is initially focused. The existing native modal handles focus trap, Escape, backdrop and focus restoration; its new optional props leave other callers unchanged. All dialog buttons are disabled while pending. There is no form submission or title Enter handler; a synchronous busy ref fences duplicate clicks.
- DELETE uses the card's current expectedRevision. Validated 202/200 removes the card immediately and focuses "Project deleted. Cleanup continues in the background." A 404 removes the card with "This project is no longer available." but does not confirm deletion or erase handles. 409 keeps it and says "This project changed elsewhere. Refresh and try again." 503/network/offline offers retry within the same dialog. 500 uses "Couldn't delete this project. Please try again later or contact an admin." No message claims physical purge. Failure does not remove the card or erase local access.
- The existing cap copy now states that projects still being deleted count until cleanup finishes. The cap itself is unchanged. Only the two exact-copy expectations in tests/projects.spec.ts changed; no assertion or timeout was weakened.
- Any observed owned load/save/rename/Duplicate HTTP 404, including HTML/non-JSON responses, places the matching open editor into typed `unavailable`. GET/rename/Duplicate clients notify its coordinator; save and reconciliation outcomes do so directly. The coordinator aborts the flight and cancels debounce/retry, fences late acknowledgements and blocks manual Retry, online events, further edits and failed-sign-out resumption from restarting saves. The in-memory draft stays in the editor, never rebased or recreated.
- The owned deletion receipt endpoint is checked without caching. Only valid deleting/deleted/purged confirms "This project was deleted". A missing/foreign/malformed/failed receipt uses "This project is no longer available". The pending panel never shows Saved. Copy draft and Download draft reuse the conflict panel's cue-text copy/Unicode SRT download behavior and safe unsaved filename; Back to projects clears the native unload guard then uses Next navigation. Initial server-side not-found routing remains unchanged; this state is for a project already open.
- Confirmed deletion notifies/fences local listeners before clearing exactly `sourceHandleKey(accountId,projectId)` through the existing store API. The source coordinator aborts pending probes, drops candidates, releases accepted media via the existing release callback and blocks late writes; a delayed accepted-handle save clears the exact key again after finishing. Repeated confirmed receipts do not release the same accepted generation twice. Broadcast notices are advisory: the owned status endpoint must validate them before cleanup listeners run, then account/project identity is checked again. There is no real-time server subscription: remote deletion is discovered on a relevant request, or through a verified same-origin notice.
- Generic unavailability/session invalidation fences recovery without erasing handles or accepted media. Failed sign-out/Stay remains unchanged. No local file, other project/account handle, legacy unscoped key or account-wide source store is deleted by the project-deletion path. Storage failures remain possible and are not reported as physical purge.

### Test fixtures and visual candidates

New mock-only delete/status RPC handlers extend the existing Auth stub, enforce its mocked owner boundary, validate revision/idempotency outcomes and remove/scrub the mocked row/document so existing load/save/rename/Duplicate paths naturally return not-found. Fixture setup clears deletion receipts between suites. No production route/stub import, SQL or live request was added. tests/project-deletion.spec.ts covers both gate modes; confirmation/cancel/Escape/focus/Enter; 202/double-click; 409/404/503/offline retry/500; mobile keyboard; and an editor observing deletion with retained Copy/Download, stopped writes and scoped handle cleanup. New component/transport/coordinator tests cover 200 as well, all receipt states, HTML 404, account/project isolation, late saves/probes/handle writes, sign-out boundaries and remote-notice confirmation.

The first enabled browser pass had 30 passed, 1 failed, 1 gate-mode skip and 3 not run: a new offline-retry test used a global alert selector that also matched Next's route announcer. The selector was scoped to the deletion dialog in both new specs. The complete corrected rerun had 34 passed / 1 gate-mode skip; it included all 24 candidate captures. No retry, tolerance increase, timeout increase or assertion removal was used. A later final run records the strengthened attached-media assertions below.

New review-only candidates are captured at 1440x900 and 390x844, light and dark, with animations disabled, caret hidden and hover/focus removed. Exact names:
- tests/project-deletion-visual-candidates/deletion-confirm-light-desktop.png
- tests/project-deletion-visual-candidates/deletion-confirm-light-mobile.png
- tests/project-deletion-visual-candidates/deletion-confirm-dark-desktop.png
- tests/project-deletion-visual-candidates/deletion-confirm-dark-mobile.png
- tests/project-deletion-visual-candidates/deletion-conflict-light-desktop.png
- tests/project-deletion-visual-candidates/deletion-conflict-light-mobile.png
- tests/project-deletion-visual-candidates/deletion-conflict-dark-desktop.png
- tests/project-deletion-visual-candidates/deletion-conflict-dark-mobile.png
- tests/project-deletion-visual-candidates/deletion-retryable-light-desktop.png
- tests/project-deletion-visual-candidates/deletion-retryable-light-mobile.png
- tests/project-deletion-visual-candidates/deletion-retryable-dark-desktop.png
- tests/project-deletion-visual-candidates/deletion-retryable-dark-mobile.png
- tests/project-deletion-visual-candidates/deletion-failed-light-desktop.png
- tests/project-deletion-visual-candidates/deletion-failed-light-mobile.png
- tests/project-deletion-visual-candidates/deletion-failed-dark-desktop.png
- tests/project-deletion-visual-candidates/deletion-failed-dark-mobile.png
- tests/project-deletion-visual-candidates/deletion-deleted-light-desktop.png
- tests/project-deletion-visual-candidates/deletion-deleted-light-mobile.png
- tests/project-deletion-visual-candidates/deletion-deleted-dark-desktop.png
- tests/project-deletion-visual-candidates/deletion-deleted-dark-mobile.png
- tests/project-deletion-visual-candidates/deletion-not-found-light-desktop.png
- tests/project-deletion-visual-candidates/deletion-not-found-light-mobile.png
- tests/project-deletion-visual-candidates/deletion-not-found-dark-desktop.png
- tests/project-deletion-visual-candidates/deletion-not-found-dark-mobile.png

Representative mobile confirmation and desktop unavailable-panel candidates were visually inspected. All candidates remain UNTRACKED/UNSTAGED and PENDING owner approval; no baseline is promoted. Existing tracked visual comparison results and exact differing names are recorded below after the report-only run.

### Allowlist versus actual files

Actual implementation/spec paths (all inside the announced families; ModalDialog addition separately announced):
- app/projects/page.tsx
- app/styles.css
- components/editor/EditorClient.tsx
- components/editor/ProjectConflictPanel.test.tsx
- components/editor/ProjectConflictPanel.tsx
- components/editor/ProjectSaveStatus.tsx
- components/editor/useProjectPersistence.test.tsx
- components/editor/useProjectPersistence.ts
- components/editor/useSourceReconnect.test.tsx
- components/editor/useSourceReconnect.ts
- components/projects/ProjectCard.tsx
- components/projects/ProjectDialogs.test.tsx
- components/projects/ProjectDialogs.tsx
- components/projects/ProjectsDashboard.test.tsx
- components/projects/ProjectsDashboard.tsx
- components/ui/ModalDialog.tsx
- lib/media/sourceReconnect.test.ts
- lib/media/sourceReconnect.ts
- lib/projects/projectClient.test.ts
- lib/projects/projectClient.ts
- lib/projects/projectDeleteFlag.ts
- lib/projects/projectDeletionClient.test.ts
- lib/projects/projectDeletionClient.ts
- lib/projects/projectLocalCleanup.test.ts
- lib/projects/projectLocalCleanup.ts
- lib/projects/projectPersistenceClient.test.ts
- lib/projects/projectPersistenceClient.ts
- lib/projects/projectSaveCoordinator.test.ts
- lib/projects/projectSaveCoordinator.ts
- lib/projects/projectState.ts
- tests/project-deletion-candidates.spec.ts
- tests/project-deletion.spec.ts
- tests/projects.spec.ts
- tests/support/supabase-auth-stub.mjs
- Test/evidence/phase5_stageF.md (this appended F3 section)
- supabase/README.md (appended F3 usage/limitations)

Commit split: (1) logic/API typing/local cleanup and tests, including the typed save-status label; (2) dashboard/editor UI and hook integration/tests; (3) mock specs/stub fixtures; (4) evidence/README. Images are excluded from every commit.

### Limits / NOT RUN

Mocks do not prove real cross-tab delivery, native persisted FileSystemFileHandle permissions/transaction durability, other-device cleanup, hosted authorization/RLS/cookies, worker scheduling, physical purge or the over-two-hour barrier. They prove the authored client behavior against controlled receipts, transport failures and simulated local records. The worker and F1/F2 state were not reverified live. NOT RUN: SQL execution/migration apply/rollback, Supabase CLI/MCP, real Auth/transcription/provider/storage calls, hosted smoke/live suites, deployment, email, scheduling, production activation or git push. No env file was manually opened/read/printed. Existing Next runners load .env.local automatically and override the public URL/key for their local stub; other env values remain in the process, an already documented runner limitation.


### Mocked browser and report-only visual results

- Enabled F3 full group: 34 passed / 1 intentional gate-off skip, including all 24 captures. Final functional-only enabled rerun after strengthening the accepted-media/handle assertions: 10 passed / 1 intentional gate-off skip (21.4s). No retries. The disabled-gate assertion passed separately in the broad default-mode run, so both modes were exercised.
- Broad default-gate regression command: `playwright test tests/login.spec.ts tests/auth-recovery.spec.ts tests/projects.spec.ts tests/project-persistence.spec.ts tests/project-persistence-2b2.spec.ts tests/source-reconnect.spec.ts tests/editor-layout.spec.ts tests/editor-shell.spec.ts tests/transcription-flow.spec.ts tests/transitions.spec.ts tests/modal-dialog.spec.ts tests/export-options.spec.ts tests/project-deletion.spec.ts --workers=1 --reporter=json`. Result: 149 passed / 8 intentional enabled-gate skips / 6 screenshot failures (465.67s), zero non-visual failures and zero flaky results. This includes the complete local MP4 resolution/quality matrix; no export implementation changed. Of the 149 passed cases, 18 are embedded visual assertions and 131 are functional. The 8 enabled-only cases passed in the enabled run.
- The 6 embedded screenshot differences are timeline light/dark, waveform light/dark and export-options light/dark. All six actual images are pixel-identical to the pre-F3 candidates already committed by the owner under tests/editor-layout-candidates. No regression was hidden by skipping those tests.
- Production-CSP report-only command: `playwright test --config=playwright.production.config.ts tests/visual-shell.spec.ts tests/projects-visual.spec.ts tests/project-persistence-visual.spec.ts tests/source-reconnect-visual.spec.ts tests/auth-recovery-visual.spec.ts --workers=1 --reporter=json`. Result: 62 passed / 72 screenshot failures (285.45s), zero non-visual failures, skips or flaky results. Projects 24/24 passed; recovery 24/24 passed; shell 8 passed / 10 screenshot differences; persistence 20 screenshot differences; source 6 passed / 42 screenshot differences. Existing transport tests stop at their first differing empty-state assertion; the six later scrubber assertions were not reached and are not claimed as passing.
- Combined exact observed baseline inventory: 78 unique paths, all previously recorded by the separate layout task. 77 actual outputs are pixel-identical to the owner's pre-F3 candidates. The remaining `polish-source-audio-notice-dark-desktop-production-csp-win32.png` has just 2 changed pixels relative to that prior candidate, within the half-open box (17,706)-(19,708) at a timeline corner. Both full images were inspected; all other pixels are identical. The cause of that tiny corner variation is not established by this run. No tolerance, source workaround, image update or baseline promotion was used.
- The complete machine-readable inventory is tests/project-deletion-visual-candidates/differing-baselines.json, with per-path prior-capture comparisons. Regression/production summary JSON and actual screenshots are in that same UNTRACKED/UNSTAGED candidate directory. There are 102 PNGs: 24 new F3 state candidates plus 78 report-only actual images. No tracked PNG changed. These comparisons remain PENDING owner review; they are not a clean visual-baseline pass.

Exact tracked baseline paths with differing renders in this run (not modified):
- tests/editor-shell.spec.ts-snapshots/timeline-dark-win32.png
- tests/editor-shell.spec.ts-snapshots/timeline-light-win32.png
- tests/editor-shell.spec.ts-snapshots/waveform-dark-win32.png
- tests/editor-shell.spec.ts-snapshots/waveform-light-win32.png
- tests/export-options.spec.ts-snapshots/export-options-dark-win32.png
- tests/export-options.spec.ts-snapshots/export-options-light-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-dark-desktop-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-dark-mobile-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-light-desktop-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-conflict-light-mobile-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-dark-desktop-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-dark-mobile-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-light-desktop-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-failed-light-mobile-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-dark-desktop-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-dark-mobile-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-light-desktop-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-offline-light-mobile-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-dark-desktop-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-dark-mobile-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-light-desktop-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-saved-light-mobile-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-dark-desktop-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-dark-mobile-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-light-desktop-production-csp-win32.png
- tests/project-persistence-visual.spec.ts-snapshots/persistence-saving-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-dark-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-dark-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-attached-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-audio-notice-dark-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-audio-notice-dark-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-audio-notice-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-audio-notice-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-checking-dark-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-checking-dark-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-checking-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-checking-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-compare-mismatch-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-compare-mismatch-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-compare-probable-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-compare-probable-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-access-dark-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-access-dark-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-access-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-access-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-removed-dark-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-removed-dark-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-removed-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-legacy-removed-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-permission-needed-dark-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-permission-needed-dark-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-permission-needed-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-permission-needed-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-session-ended-dark-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-session-ended-dark-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-session-ended-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-session-ended-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-timing-review-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-timing-review-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unavailable-dark-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unavailable-dark-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unavailable-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unavailable-light-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-dark-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-dark-mobile-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-light-desktop-production-csp-win32.png
- tests/source-reconnect-visual.spec.ts-snapshots/polish-source-unresolved-timing-light-mobile-production-csp-win32.png
- tests/visual-shell.spec.ts-snapshots/editor-empty-dark-desktop-production-csp-win32.png
- tests/visual-shell.spec.ts-snapshots/editor-empty-dark-mobile-production-csp-win32.png
- tests/visual-shell.spec.ts-snapshots/editor-empty-light-desktop-production-csp-win32.png
- tests/visual-shell.spec.ts-snapshots/editor-empty-light-mobile-production-csp-win32.png
- tests/visual-shell.spec.ts-snapshots/editor-loaded-dark-desktop-production-csp-win32.png
- tests/visual-shell.spec.ts-snapshots/editor-loaded-dark-mobile-production-csp-win32.png
- tests/visual-shell.spec.ts-snapshots/editor-loaded-light-desktop-production-csp-win32.png
- tests/visual-shell.spec.ts-snapshots/editor-loaded-light-mobile-production-csp-win32.png
- tests/visual-shell.spec.ts-snapshots/transport-empty-dark-production-csp-win32.png
- tests/visual-shell.spec.ts-snapshots/transport-empty-light-production-csp-win32.png

### Offline check method

Typecheck and lint pass. Targeted Vitest: 19 files / 260 tests passed, including the four repository guards (text encoding, committed secrets, client/server boundary and Auth-stub boundary). Tests include the three new transport/notification cases added after the first full run; the final full-suite result is recorded below. The initial full suite had 189 passed / 6 skipped files and 2,792 passed / 54 skipped tests (105.96s), before those three cases were added. Zero tests were deleted or weakened; existing expected not-found state assertions now require unavailable instead of retryable failure, and the two project-cap copy expectations were expanded without changing their meanings or timeouts.

Every Vitest invocation removes all case-insensitive RUN_ environment opt-ins and uses the Node startVitest API with run:true, watch:false, maxWorkers:2 and Vite envDir:false. The final full suite is run without browser servers competing for CPU. Playwright subprocesses also remove RUN_ opt-ins, explicitly target only the local mocked suites above, and use one worker; no update-snapshots or -u flag is used. No tracked snapshot, timeout, project configuration, retry count or screenshot threshold changed. The original normalized contents of app/styles.css, this evidence report and supabase/README.md remain intact as prefixes; all additions are appended. API/auth/SQL/worker/renderer/export protected paths have an empty diff.


### Final verification

Final isolated full Vitest: **189 files passed / 6 skipped; 2,795 tests passed / 54 skipped / 0 failed (72.61s)**. Delta versus the last reported pre-F3 baseline of 2,751 passed / 54 skipped: **+44 passed / unchanged skips**, with zero tests deleted; the baseline was not rerun on a separate checkout. Final typecheck and lint both pass with no lint warnings. Targeted suite remains 19 files / 260 passed; all four guards are also rerun after final evidence edits. git diff --check passes. Browser servers have exited and ports 3000, 3100 and 54329 are clear. The VS Code Playwright test-server process is editor infrastructure and was not stopped; it is not listening on those application/stub ports.

The final enabled functional run is 10 passed / 1 intentionally gate-off skipped, and the gate-off case passed in the broad default-mode run. The exact report-only screenshot results, prior-output comparison and all names above are retained openly. No tracked PNG was changed, no candidate was staged, and the production feature flag remains false. Nothing was applied, deployed, scheduled or pushed during F3.


### Commit boundaries and final disposition

1. `f078cf1` - feat: add gated project deletion client and terminal unavailable logic (15 files).
2. `8769274` - feat: add project delete dialog and unavailable draft recovery (15 files).
3. `36c42e9` - test: cover gated project deletion and local cleanup with mocks (4 files).
4. Evidence/README-only commit follows these three; no image is included.

The actual 36 tracked paths match the allowlist listed above (15 logic/typed-status paths, 15 UI/hook paths, 4 spec/stub paths and 2 docs). There are no API route, SQL/migration/verification/rollback, auth, worker, renderer/export, Playwright config, guard or tracked-image edits. Final state is expected to contain only `?? tests/project-deletion-visual-candidates/`; every PNG and its comparison JSON remains unstaged. Four final guards pass (14 tests), and the feature constant remains false. No apply/deploy/push occurred during F3.


### Delete enabled - 2026-10-29

Owner-approved F3 visuals and owner-reported live purge proof: request ids **632** and **636**, covering an empty project and a project with jobs, both purged with rows/jobs gone. This agent did not rerun the live proof. Starting HEAD e236c9c was clean; Update#08 already tracked the previous candidates.

PROJECT_DELETE_ENABLED is now true and is the server page's only switch; the PLAYWRIGHT_TEST / PROJECT_DELETE_TEST_ENABLED deletion override is removed. The flag-pin test expects true, and browser specs read the constant directly. The conditional flag-off browser case and its assertions remain but skip while production is enabled. Explicit flag-off coverage passes using F3's existing deleteEnabled={false} component prop for an owned account: disabled button, unchanged explanation, no dialog/delete call. The existing projects browser test now verifies enabled Delete and absence of the disabled explanation. No test or assertion was deleted; no timeout/threshold changed.

Verification: typecheck/lint PASS; targeted Vitest **66 passed**, including four guards; full Vitest **2,796 passed / 54 skipped (72.91s)**, **+1 passed** from F3 and zero deleted; mocked F3/candidate/projects specs **51 passed / 1 intentional flag-off skip (1.2m)**. RUN_ opt-ins were removed, Vitest used envDir:false/maxWorkers:2, and no deletion override env vars were supplied. All 24 fresh captures are byte-identical to the owner-approved F3 captures and remain unstaged under tests/project-deletion-visual-candidates/delete-enabled/. Every tracked PNG is unchanged. Final four guards pass (14 tests) and git diff --check passes. Ports 3000/3100/54329 are clear after server exit.

Allowlist and actual changes match: the five requested flag/test/page/README/evidence files plus ProjectsDashboard.test.tsx, tests/projects.spec.ts, tests/project-deletion.spec.ts and tests/project-deletion-candidates.spec.ts. No candidate is staged. NOT RUN: live proof rerun/services, SQL/apply, deployment, baseline comparisons/updates or push. No env file was manually opened/read/printed.
