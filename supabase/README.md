# Supabase Environment & Secret Setup Guide

This guide documents the administrative setup required after a database reset or initial provisioning.

> **CRITICAL SECURITY RULE**: Never put plaintext credentials or live secrets in migration SQL files, scripts, or git repositories. All secret values must be set by operators through the Supabase Dashboard, Vault SQL Editor, or the Supabase CLI using placeholders.

---

## 1. Vault Secrets (Database SQL Editor)

The pg_cron scheduler invokes `public.trigger_cleanup_edge_function()`, which decrypts two configuration values from Supabase Vault:
1. `cleanup_function_url`: The HTTPS endpoint of the deployed Edge Function.
2. `cleanup_function_key`: The shared secret matching `CLEANUP_SECRET`.

To set these values after a database reset, run the following commands in the Supabase **SQL Editor** (or via administrative psql):

```sql
-- 1. Store the cleanup function URL
select vault.create_secret(
  'https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/cleanup-expired-media',
  'cleanup_function_url',
  'Cleanup Edge Function Endpoint'
);

-- 2. Store the shared authorization key
select vault.create_secret(
  '<YOUR_RANDOM_CLEANUP_SECRET>',
  'cleanup_function_key',
  'Cleanup Edge Function Authorization Key'
);
```

To update an existing secret without viewing it:
```sql
select vault.update_secret(
  (select id from vault.secrets where name = 'cleanup_function_url'),
  'https://<YOUR_PROJECT_REF>.supabase.co/functions/v1/cleanup-expired-media',
  'cleanup_function_url'
);
```

---

## 2. Supabase Edge Function Secrets (CLI)

The `cleanup-expired-media` Edge Function validates authorization via exact, constant-time comparison against `CLEANUP_SECRET`.

Set the secret using the Supabase CLI:

```bash
supabase secrets set CLEANUP_SECRET=<YOUR_RANDOM_CLEANUP_SECRET>
```

---

## 3. Deploying the Edge Function

Deploy the function with the `--no-verify-jwt` flag so that Supabase Gateway allows custom Bearer tokens to reach the Edge Function handler:

```bash
supabase functions deploy cleanup-expired-media --no-verify-jwt
```

*Note: The function itself enforces strict, constant-time authorization checking with `CLEANUP_SECRET` and fails closed (HTTP 500) if the variable is missing.*

---

## 4. Disabled spike and production privileged clients

`/api/transcribe/executor` is disabled in **every** environment: POST returns
403 in production and 410 elsewhere. Setting `SPIKE_SECRET` does not enable it.
Historical platform-spike instructions and fixtures below are archival; use the
authenticated reservation/finalize/status/retry/cancel flow for current work.

`SUPABASE_SERVICE_ROLE_KEY` is a server-only production credential, not merely a
migration/test credential. Current server routes and preset repositories use
`lib/supabase/admin.ts`; the transcription dependency adapter uses its privileged
RPC client; cleanup uses its Edge environment credential after checking
`CLEANUP_SECRET`. Never expose it through NEXT_PUBLIC variables, browser clients,
client components or logs. Session clients use the publishable key and RLS.
Server handlers must verify users and ownership before privileged access.

The existing executor gate can require its historical SPIKE_SECRET variable
for configuration compatibility; that does not reactivate the disabled route.

---

## 5. Explicit live-test opt-ins

Plain `npm test` does not opt in to database, Storage, or deployed executor
tests. Live tests run only when their flags have the exact value `1`:

- `RUN_LIVE_DB_TESTS=1` enables the Supabase database and Storage suites.
- `RUN_PLATFORM_SPIKE=1` enables the paid five-fixture executor gate, and only
  when `RUN_LIVE_DB_TESTS=1` is also set.

Other values, including `true`, `yes`, and `01`, do not opt in. The database
suite reads these local variable names when opted in:
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, and `DATABASE_URL`. The deployed
executor gate additionally requires `PREVIEW_URL`, `SPIKE_SECRET`, and
`VERCEL_AUTOMATION_BYPASS_SECRET`. Keep their values only in ignored local or
host-managed environment configuration.

---

## 6. Read-only checkpoint verification

Run [`verification/checkpoint1_readonly.sql`](verification/checkpoint1_readonly.sql)
in the Supabase SQL Editor. It returns one result set with `check_name`,
`status`, and `detail` rows for profile policy/grant hardening, the signup
trigger, function ownership/search path/execute grants, and cleanup retry
state. It does not mutate data and does not read Vault values.

Use `supabase migration list` to compare local and remote migration history.
Do not use `db push`, `migration up`, or any apply command for verification.

---

## 7. Retryable Storage cleanup rollout and behavior

The rollout order is:

1. Apply `20261014082501_make_storage_cleanup_retryable.sql`.
2. Deploy `cleanup-expired-media` from the same reviewed revision.

This order is backward compatible. The migration preserves the old
`cleanup_expired_jobs(integer)` result shape, so the previously deployed Edge
Function still runs if Cron fires between the two steps. It may delete an
object without clearing the new pending marker; the new function subsequently
reconciles that idempotent delete and clears the marker. The reverse order is
also safe because the new function detects missing retry RPCs and uses its
legacy path until the migration is present, but migration-first is the
documented operational order.

Quota is released once, during the active-to-`expired` transition. Storage
deletion work is then claimed with a token and lease. A failed deletion keeps
the object path and pending marker, records only a stable error code, and uses
exponential backoff capped at one hour. Retries never stop. On the fifth failed
attempt the row's operator-alert flag becomes true and remains a single flag,
not a repeated alert event. A successful delete clears the pending state and
stored object path. Cleanup retries do not alter terminal job statuses.

The local CLI directory `supabase/.temp/` is transient and must not be
committed; it is covered by `.gitignore`.

---

## 8. Step 5 staff account administration

The named account owner is **Ravindu Sankalpa (Super Admin)**. Step 5 supports
only administrator-created email/password users. Public sign-up, invitations,
self-service recovery, social login, and anonymous login are not application
features in this phase.

### Project Auth settings

In the Supabase Dashboard, open **Authentication > Providers > Email** and keep
**Allow new users to sign up** disabled. In the Auth general configuration,
keep **Allow anonymous sign-ins** disabled. Supabase documents that disabling
new-user sign-up still permits existing users to sign in.

The browser and user-scoped SSR clients use only
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Keep that variable configured locally
and for the required Vercel environments. `SUPABASE_SERVICE_ROLE_KEY` remains a
separate server-only credential and must never be exposed through a
`NEXT_PUBLIC_` variable or browser bundle.

### Create a user

1. Open **Authentication > Users** in the Supabase Dashboard.
2. Choose **Add user > Create new user**.
3. Enter the staff member's email and a temporary password, then create the
   account. Communicate the temporary password through a separate secure
   channel.
4. Confirm that the `handle_new_user` trigger created the matching
   `public.profiles` row before granting the staff member access to CaptionDeck.

Do not use **Send invitation** for Step 5. CaptionDeck does not yet provide the
invite callback and password-setup flow; invitations are deferred to Phase 5.

### Reset an admin-created user's password

Supabase's documented reset mechanism that does not require a recovery page is
the server-only Admin API:

```ts
await supabase.auth.admin.updateUserById(userId, {
  password: "<NEW_TEMPORARY_PASSWORD>",
});
```

Run this only from a trusted, temporary administrative process whose Supabase
client holds the service-role credential. Never run it in CaptionDeck browser
code, paste the credential into a browser console, or commit the temporary
password. Check and handle the returned `error`, communicate the new temporary
password securely, and remove the temporary process when finished. A
user-facing recovery/change-password flow and forced replacement of temporary
passwords remain Phase 5 work.

Do not delete and recreate the user as a password-reset procedure. In this
schema, deleting `auth.users` cascades to `public.profiles`; profile deletion
then cascades to owned `projects`, `usage_ledger`, `transcription_jobs`, and
`export_jobs`. Supabase also notes that user deletion can be blocked while the
user owns Storage objects. Updating the existing Auth user's password is the
least destructive supported procedure.

### Disable access

Use the Dashboard action for the user under **Authentication > Users** to ban
the account (or use the server-only Admin API's `ban_duration` field). A ban
blocks new sign-ins but does not immediately invalidate an access token that
has already been issued. That token may remain usable until its expiry; the
Supabase default JWT lifetime is one hour. The lifetime can be shortened under
**Authentication > Sessions**, with the documented trade-off that very short
lifetimes increase refresh load and clock-skew failures.

Immediate revocation checks for sensitive operations, a staff allowlist, and
the full account administration/recovery workflow are Phase 5 items. Until
then, disabling an account must be treated as taking full effect no later than
the access-token expiry window.

### Session enforcement and offline/live verification

CaptionDeck stores user sessions in cookies through `@supabase/ssr`. The proxy
uses `getClaims()` only as an optimistic redirect and token-refresh layer.
Protected pages and Route Handlers use the shared authoritative `getUser()`
guard; authorization never trusts user-editable metadata or `getSession()`.
Authenticated pages are dynamically rendered so responses that read or refresh
cookies are not shared through a cache.

The normal Playwright suites use the test-only local Auth stub started by the
Playwright server runners. No application module imports that stub. To run the
destructive live lifecycle test deliberately in PowerShell, use:

```powershell
$env:RUN_LIVE_DB_TESTS='1'
npm run test:auth:live
```

Only the exact value `1` opts in. The live test creates and deletes its own
test user, checks sign-in, `/editor`, sign-out, loss of access, and rejection of
public sign-up. Run it only against the intended development project after
reviewing its configured environment variable names; plain `npm test` never
runs it.

---

## 9. Step 6 reservation limits and rollout

Before applying the Step 6 migration, run
[`verification/step6_readonly.sql`](verification/step6_readonly.sql) in the
Supabase SQL Editor. Its legacy-object rows must be reviewed first: it reports
only counts and known byte totals and intentionally omits object paths. The
migration initializes its capacity counter conservatively and does not delete
Storage objects.

The configured defaults in `public.transcription_reservation_config` are:

- Project Storage allocation: `1000000000` bytes (1 GB Free-plan allocation,
  assumed to be dedicated to CaptionDeck).
- CaptionDeck application budget: `800000000` bytes (80% of the allocation).
- Per-job audio ceiling and bucket file-size limit: `16777216` bytes (16 MiB).
- Reservation request rate: 5 new keys per 60 seconds per user. A valid
  same-key replay neither consumes nor is blocked by this limit.
- Active upload slot: 8100 seconds (the two-hour signed-token lifetime plus a
  15-minute margin).
- Orphan temporary-audio retention: 82800 seconds (23 hours; hourly cleanup
  means the nominal deletion window is at most about 24 hours).
- Daily job and audio-byte limits: `NULL`, meaning unlimited. Daily reserved
  and completed counters are still recorded.

Only stale `reserved` or `uploading` work may be superseded by a new
reservation for the same user. Supersession releases that job's daily quota
once, retains its object path and application-capacity reservation, and queues
it for Storage cleanup. Application capacity is released only after Storage
deletion succeeds.

Recommended rollout order:

1. Run the read-only legacy-object query above and investigate every `REVIEW`.
2. Apply `20261015064700_phase2_step6_atomic_reservation.sql`.
3. Run the opt-in live suites against the development project.
4. Deploy the application revision containing the protected reservation route.

Applying the migration before deploying the route is backward compatible: the
existing application does not call the new RPC, while the existing cleanup
Edge Function uses unchanged RPC result shapes. Deploying the route first is
also fail-closed (reservation requests receive a safe server error until the
RPC exists), but migration-first avoids that temporary outage.

### Changing limits later

Use an administrative SQL session and update the singleton row. Omit fields
that are not changing:

```sql
update public.transcription_reservation_config
set storage_allocation_bytes = 1000000000,
    storage_budget_bytes = 800000000,
    rate_limit_count = 5,
    rate_limit_window_seconds = 60,
    daily_job_limit = null,
    daily_audio_byte_limit = null,
    active_upload_slot_seconds = 8100,
    orphan_retention_seconds = 82800,
    updated_at = clock_timestamp()
where singleton;
```

Keep the reservation ceiling and bucket limit equal when changing either, and
keep the value below 50 MB:

```sql
begin;

update public.transcription_reservation_config
set audio_byte_ceiling = 16777216,
    updated_at = clock_timestamp()
where singleton;

update storage.buckets
set file_size_limit = 16777216,
    allowed_mime_types = array['audio/wav']
where id = 'transcription-audio';

commit;
```

To enable finite daily limits later, replace either `NULL` with a positive
integer. Changing limits does not retroactively rewrite existing jobs or usage
rows. Never reduce the application budget below
`public.transcription_storage_capacity.reserved_bytes`; inspect that value
first in an administrative session.

The Step 6 database/Storage suite is destructive only to users, projects,
jobs, and objects that it creates itself. It snapshots and restores the config
and capacity rows. Run it only against the intended development project:

```powershell
$env:RUN_LIVE_DB_TESTS='1'
npm test -- tests/reservation-live.test.ts tests/tenant-isolation.test.ts
```

---

## 10. Step 7 executor quota ledger and result lifetime

Step 7 adds a 7200-second retry window. The singleton setting is
`public.transcription_reservation_config.retry_window_seconds`; change it only
through reviewed administrative SQL. A first failed or timed-out attempt keeps
its audio cleanup-pending but not due until the earlier of this window or the
job's existing `expires_at`. A second attempt cannot be retried.

Three timestamps make accounting release-once:

- `usage_reservation_released_at` guards the one decrement of daily reserved
  jobs and bytes.
- `usage_completion_recorded_at` guards the one increment of daily completed
  jobs and bytes.
- `storage_budget_released_at` guards the one decrement of application Storage
  capacity, and is set only after the Storage API confirms deletion.

| Transition | `reserved_count` | `reserved_audio_bytes` | `completed_count` | `completed_audio_bytes` | Storage capacity |
|---|---:|---:|---:|---:|---:|
| Initial claim | unchanged | unchanged | unchanged | unchanged | unchanged |
| Initial completion | -1 once | -expected bytes once | +1 once | +expected bytes once | unchanged |
| Initial failure | -1 once | -expected bytes once | unchanged | unchanged | unchanged |
| Initial lease timeout | -1 once | -expected bytes once | unchanged | unchanged | unchanged |
| Retry claim | unchanged | unchanged | unchanged | unchanged | unchanged |
| Retry completion | unchanged | unchanged | +1 once | +expected bytes once | unchanged |
| Retry failure or timeout | unchanged | unchanged | unchanged | unchanged | unchanged |
| Retry-window expiry | unchanged | unchanged | unchanged | unchanged | unchanged |
| New reservation supersedes older failed/timed-out retry | unchanged for the older job; the new job reserves normally | unchanged for the older job; the new job reserves normally | unchanged | unchanged | older audio remains reserved until deletion |
| Storage deletion confirmed | unchanged | unchanged | unchanged | unchanged | -job reservation once |

Counters use `greatest(0, value - delta)` as defense in depth, but the release
markers—not clamping—provide idempotency. Claim, retry, failure replay, lease
recovery and cleanup callbacks cannot release the same reservation twice.

Worked examples:

- **fail -> retry -> complete:** reservation adds one reserved job and its
  expected bytes; failure releases both once; retry changes no counter;
  completion adds one completed job and its expected bytes; confirmed deletion
  releases Storage capacity once.
- **fail -> retry -> fail:** reservation adds reserved usage; first failure
  releases it once; retry and second failure change no usage counters; confirmed
  deletion releases Storage capacity once.
- **timeout -> retry:** timeout releases reserved usage once and opens the retry
  window; retry reserves nothing. A successful retry records completion once;
  a failed retry leaves completed usage unchanged.

A new reservation for the same user permanently ends retry eligibility on
older first-attempt `failed`/`timed_out` jobs and makes their cleanup due
immediately. Profile-row locking serializes this decision against a concurrent
retry claim, and the retry RPC maps the losing case to `RETRY_NOT_AVAILABLE`
rather than exposing a unique-index error.

The validated provider result remains on `transcription_jobs.result_document`
with its model/timing metadata after temporary audio is deleted. Step 9 will
move the accepted result into the versioned project caption document; only
after that successful, concurrency-checked move may the transient job result
be cleared. Step 7 does not delete a validated result.

Step 7 rollout remains migration-first. Run the read-only verification, review
migration parity and dry-run output, apply the migration, then deploy the
matching application. The pre-Step-7 cleanup Edge Function remains compatible
because existing cleanup RPC signatures and result shapes are unchanged.

### Producing the Step 7 owner evidence

Use [`../Test/evidence/phase2_step7.md`](../Test/evidence/phase2_step7.md) as
the owner-fillable record. Do not enter secrets, cookies, signed upload tokens,
private object paths, response bodies, or Vault values.

Run the pre-apply verification, migration comparison, dry run and migration
push in this order. The first read-only result is a baseline; rerun it after
the push and record the post-apply result in the evidence file:

```powershell
npx supabase db query --linked --file supabase/verification/step7_readonly.sql
npx supabase migration list --linked
npx supabase db push --linked --dry-run --skip-vault
npx supabase db push --linked --skip-vault
npx supabase db query --linked --file supabase/verification/step7_readonly.sql
```

Then run the database lifecycle suite with its one exact opt-in:

```powershell
$env:RUN_LIVE_DB_TESTS='1'
npm run test:executor:live
Remove-Item Env:RUN_LIVE_DB_TESTS
```

Deploy the final reviewed commit to Vercel Preview, confirm its SHA in Vercel,
and set the local variable names required by the authenticated gate:
`PREVIEW_URL`, `VERCEL_AUTOMATION_BYPASS_SECRET`,
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and
`SUPABASE_SERVICE_ROLE_KEY`. Never target a Production deployment. The gate
requires both opt-ins to equal exactly `1`:

```powershell
$env:RUN_LIVE_DB_TESTS='1'
$env:RUN_EXECUTOR_GATE='1'
npm run test:executor:gate
Remove-Item Env:RUN_EXECUTOR_GATE
Remove-Item Env:RUN_LIVE_DB_TESTS
```

The gate creates and removes its own admin-created user and project, runs the
five ignored local WAV fixtures sequentially through the authenticated
reservation/upload/finalize flow, and prints its full report before asserting.
Copy only the requested timings, model, regions, deployed SHA, and cleanup and
capacity summaries into the evidence template. A plain `npm test` runs neither
the live lifecycle suite nor this deployed executor gate.

---

## 11. Phase 3 caption presets

Migration `20261021044251_phase3_caption_presets_hardening.sql` alters the
existing `public.caption_presets` table; it does not recreate it or replace its
owner RLS policies. It adds these database-enforced limits:

- names contain 1 to 60 characters after trimming;
- `preset_document` is a JSON object with a numeric `version`;
- the encoded preset document is smaller than 16 KiB;
- an owner can store at most 50 presets.

The cap is enforced by a `SECURITY DEFINER` trigger owned by `postgres`, with a
fixed empty `search_path` and a transaction advisory lock per owner. Browser
roles cannot call the trigger function directly. The application performs the
stricter versioned document validation before every write; unknown and newer
versions are rejected. Built-in templates are immutable application data and
are never stored in this table.

Use this exact owner sequence. The verification file is read-only. Review the
migration list and dry-run output before applying anything:

```powershell
npx supabase migration list --linked
npx supabase db push --linked --dry-run --skip-vault
npx supabase db push --linked --skip-vault
npx supabase db query --linked --file supabase/verification/phase3_presets_readonly.sql
```

Then run the isolated live preset suite against the intended development
project. It creates and removes its own users and rows; the exact value `1` is
required and a plain `npm test` skips it:

```powershell
$env:RUN_LIVE_DB_TESTS='1'
npx vitest run tests/caption-presets-live.test.ts --reporter=verbose
Remove-Item Env:RUN_LIVE_DB_TESTS
```

Record migration parity, every verification row, the live-suite result and
cleanup confirmation before treating saved presets as deployed. No service
role credential is used by the browser; preset routes verify the user and keep
administrative access server-only.


## 12. Phase 5 Stage A foundations (offline implementation; migration not applied)

Migration: `migrations/20261027052751_phase5_stage_a_foundations.sql`.
The migration adds legacy-safe project metadata/schema fields and constraints,
normalizes table/column/identity-sequence privileges, and removes direct browser
project DELETE. It preserves existing owner RLS, auth-trigger privileges and all
existing function definitions/EXECUTE grants. No cloud video/export bucket or
retained-export table is introduced. The editor now verifies a supplied project
ID on the server, but does not load/save documents or implement autosave.

Service-role direct grants reflect real consumers, including live fixture
cleanup: projects SELECT/INSERT/DELETE; presets/jobs/usage CRUD; cleanup history
SELECT/INSERT; reservation config/capacity SELECT/UPDATE; reservation attempts
SELECT/INSERT/DELETE plus identity-sequence USAGE/SELECT. No direct service-role
rights are needed on profiles or execution config/slots: existing definer RPCs
and auth triggers execute with their existing trusted owners. Browser roles
have no operational-table/sequence access. Browser-owned project deletion stays
disabled until cleanup-aware deletion exists; never replace that with raw
cascading deletion that loses job cleanup paths and reserved-byte accounting.

### Owner apply and verify (written only; not run by the agent)

Review the exact migration and the evidence consumer inventory before applying.
In the intended linked project, inspect migration parity and run the SELECT-only
`verification/phase5_stage_a_readonly.sql` through Dashboard SQL Editor before
and after application. The report includes policies/USING/WITH CHECK, effective
table/column/sequence privileges, FK indexes, constraint validation, function
security, all buckets/Storage policies and incompatible-project counts. It
contains no row content, decrypted Vault values or mutating statements.
Unknown policies/grantees, unsafe internal/column grants and constraint/index
drift fail the migration; inspect the cause rather than bypassing the preflight.
Known historical Supabase default grants on original tables are deliberately
normalized, not treated as permission to remove arbitrary custom grants.

```powershell
npx supabase --help
npx supabase db push --help
npx supabase migration list --help
npx supabase migration list --linked
npx supabase db push --linked --dry-run
# STOP if anything except the reviewed foundations migration is pending.
# Inspect the read-only verification report, invalid counts and owner backup.
npx supabase db push --linked
npx supabase migration list --linked
# Run verification/phase5_stage_a_readonly.sql again in Dashboard SQL Editor.
```

Do not apply with invalid legacy data; no migration coerces existing documents
or invents fingerprints. Plan a low-activity window for validation/index locks;
the transaction uses a five-second lock timeout. Do not replay DDL on the live
project as an idempotence test. Database application and live acceptance require
separate owner action. SQL text contracts are not database execution proof.

### Dashboard-only staff account checklist

Keep public sign-up and anonymous sign-ins disabled. The owner creates/invites
staff through Supabase Dashboard; there is no in-app administrator console.
Verify Site URL/redirect allowlist and email delivery configuration there.
Invitation/recovery completion UX belongs to Stage 5B; do not promise it is
implemented by these foundations. Existing login/password and header sign-out
remain the current application flow.

For deactivation, revoke sessions/disable access using Dashboard controls first;
existing access-token lifetime must be considered. Before deleting an account,
inventory its jobs/objects, stop or finish active work and complete media cleanup
and capacity release. Account/project cascades do not delete Storage objects.
Do not delete the account to bypass the staged cleanup-aware deletion workflow.
Never paste credentials into documentation or command transcripts.
