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

## 8. Staff account administration and password recovery (Phase 5 Stage B)

This section supersedes the historical Step 5 instructions that deferred invites
or suggested distributing temporary passwords through a separate Admin API
process. The owner administers accounts in Supabase Dashboard; CaptionDeck has
no administrator console, public registration, magic-link login, credits or
billing interface. Do not delete/recreate a user to reset a password.

### Deployment prerequisites and Auth settings (owner tasks)

Do not apply the email templates below until the recovery pages and POST
confirmation handler are deployed at the configured Site URL. The pages and
mocked specs were authored offline; real recovery/invitation acceptance is NOT
established by unit tests.

1. For this development/test project, set **Authentication > URL Configuration >
   Site URL** to the stable Preview app origin, with no application subpath or
   trailing slash. Confirm the actual host in the owner's deployment records;
   no host is guessed here. Use a separate production Supabase project and
   production Site URL at Phase 6. Do not change a production project's Site URL
   to test a local branch.
2. Keep Email/password enabled, public sign-up disabled and anonymous sign-ins
   disabled. Invitations are owner-initiated through Dashboard. App reset
   requests call resetPasswordForEmail without redirectTo; the custom templates
   below explicitly use SiteURL. No extra app-origin/flow-secret setting, sealed/setup cookie, next parameter
   or additional env setting is required.
3. No redirect-allowlist entry is introduced solely for this SiteURL/token-hash
   flow. Review any existing Redirect URLs for other legitimate integrations
   without broadening them. Whether an existing unrelated integration needs
   entries is **owner to confirm**. The template's SiteURL determines the email
   destination; an allowlist does not select a local/Preview host for it.
4. Set the Dashboard password minimum to **12 characters**. Review strength and
   secure-password-change requirements, and enable leaked-password protection
   if the project's plan offers it (availability/settings: **owner to confirm**).
   The new-password form uses a 12-character minimum and 1,024-character upper
   bound; existing sign-in password validation remains unchanged. Auth is the
   authority for additional password/reauthentication rules.
5. Configure a suitable custom SMTP provider, verified sender and From address
   for staff invitations/reset volume. Confirm delivery, suppression/spam and
   project/provider rate limits. Disable tracking/link rewriting for Auth
   emails. Supabase's built-in sender is not a production delivery guarantee;
   current restrictions and actual project settings are **owner to confirm**.
6. Record recovery/invite token expiry, JWT/session lifetime, secure password
   change/reauthentication settings and available revocation controls. Do not
   change global session policy merely to satisfy a mocked test.

### Reset Password email template (owner to apply after deployment)

Subject: `Reset your CaptionDeck password`

```html
<h2>Reset your CaptionDeck password</h2>
<p>Use this link to choose a new password for CaptionDeck.</p>
<p><a href="{{ .SiteURL }}/auth/continue?token_hash={{ .TokenHash }}&amp;type=recovery">Reset password</a></p>
<p>If you did not request this, you can ignore this email.</p>
```

### Invite user email template (owner to apply after deployment)

Subject: `You are invited to CaptionDeck`

```html
<h2>You are invited to CaptionDeck</h2>
<p>Your Cosmetics.lk administrator invited you to CaptionDeck.</p>
<p><a href="{{ .SiteURL }}/auth/continue?token_hash={{ .TokenHash }}&amp;type=invite">Set your password</a></p>
<p>If you were not expecting this invitation, contact your administrator.</p>
```

There is no next parameter. TokenHash is a bearer credential with a bounded
transport-safety check, not a promised hex format; Auth verifyOtp performs real
validation. GET /auth/continue only renders a server-side hidden-input form.
The explicit Continue click posts token_hash/type to /auth/confirm, which checks
Origin/Fetch Metadata, verifies the token, writes session cookies and redirects
to /auth/set-password. No client component receives the link credentials as
props. GET /auth/confirm redirects to login without consuming a token.

Form pages use Referrer-Policy same-origin; confirmation responses use
no-referrer. A matching explicit Origin is accepted. Absent or literal-null
Origin requires Sec-Fetch-Site same-origin; mismatched Origin and cross-site
metadata fail without Auth work. The owner must validate this through a real
browser click rather than assuming a request-level mock proves it.

### Create or invite staff (Dashboard-only checklist)

1. Verify staff identity/address and the intended development/test project.
   Confirm the stable Preview pages, Site URL/templates and SMTP are ready.
2. Open Authentication > Users and use the supported Add user/Invite action.
   Prefer an invitation so the user sets their own password. If creating an
   account directly, send the user a recovery email through Dashboard so they
   choose their own password; do not build an in-app admin operation.
3. The recipient opens the invitation, clicks Continue and sees the verified
   account email on Set your password. Have them set a password and use Continue
   to editor (a full navigation). No purpose-specific heading or setup proof
   is required; the existing verified session is the password page's boundary.
4. Record the outcome without passwords, token hashes, cookie values or raw
   email links. Existing Auth triggers provision profiles; no client profile
   insertion or new SQL is needed. Confirm public sign-up remains disabled.

### Disable staff access

1. Identify the correct account and use Dashboard's supported ban/disable
   control. Revoke sessions with the Dashboard facilities available to this
   project. Exact action names and availability are **owner to confirm**.
2. Record the remaining JWT/access window; ban/sign-out is not a blanket
   promise of instantaneous invalidation of every issued access token. Validate
   the protected-route behavior under separately authorized live acceptance.
3. Preserve account/project/job rows and pending Storage cleanup. Deleting an
   account cascades database rows and does not itself delete Storage objects;
   cleanup-aware deletion is separate Stage 5C/5F work.

### Recover or force-reset an existing account

1. Verify the requester and account privately; the public reset form must not
   reveal whether an address exists. For suspected compromise, coordinate
   disable/revocation and re-enablement through the owner first.
2. Use the Dashboard password-recovery/reset-email action, with the Reset
   Password template above. App /forgot-password sends the same accepted
   response for every syntactically valid email, including provider failures;
   accepted does not promise mail delivery. Its countdown is client courtesy,
   not an authoritative provider rate limiter.
3. The user opens the fresh email link, clicks Continue, confirms the displayed
   email, and submits matching new-password fields. The action independently
   calls getUser before updateUser. Auth remains authoritative for strength,
   expiration and secure-password-change errors.
4. Confirm new-password sign-in and actual old-session behavior. Do not claim
   forced-change-at-next-login, global revocation, MFA completion or recovery-only
   password mutation: these are not implemented by the verified-session form.
5. Expired/reused recovery links offer Request a new link. Expired invitations
   direct the user to ask the owner for a new invitation. Send a new email via
   the same Dashboard procedure; do not copy a stale token or delete the user.

### Owner-run LIVE recovery/invitation acceptance (NOT RUN by the agent)

Use only the intended non-production project and designated staff test address.
Do not include live token URLs, email contents with credentials, passwords or
cookies in screenshots, console output, traces or chat. Configure platform
logging/redaction appropriately; clean redirects do not erase initial access
logs. No automatic live-mail suite is added by this offline UI stage.

- Verify custom SMTP delivery, correct subject/sender and real link shape:
  SiteURL/auth/continue with token_hash and exactly recovery or invite, no next.
- Open recovery and invitation emails in a fresh browser with no initiating
  PKCE verifier. GET/prefetch must not consume the link. Perform an actual
  keyboard/pointer Continue click and check real Origin/Fetch Metadata behavior.
- Verify redirect to a clean /auth/set-password URL, every session cookie
  persists, and the displayed email is the intended account. Check reload and
  subsequent protected access, not merely a successful verifyOtp response.
- Exercise scanner/prefetch behavior, expired links, used-link reuse, invalid
  hashes, network failure and requests from a foreign origin. Do not assume
  synthetic token acceptance establishes provider-issued hash compatibility.
- Check short/mismatched/weak/reused passwords and actual configured strength,
  leaked-password and secure-password-change/reauthentication behavior. Do not
  weaken hosted policy to make a mock pass.
- After success, verify cleared fields, full navigation to /editor, sign-in
  with the new password, and real old-session behavior. If Auth invalidates the
  current session, normal protected navigation may lead to login; do not claim
  that saving failed simply because a later navigation requires authentication.
- Confirm signed-out setup denial, header sign-out and public signup denial.
  Review every new screen in light/dark, keyboard-only and small viewport modes.
  All new/changed visuals remain PENDING owner approval until explicitly accepted.

### Owner-run mocked browser specs (author only here)

The VS Code Playwright extension can run `tests/auth-recovery.spec.ts` and
`tests/auth-recovery-visual.spec.ts` using the existing default configuration
and test-only Auth stub. The functional file is serial; run counter-dependent
functional tests in isolation (one worker, without concurrent verification
specs) because verify-count is global to that mock server. Do not use production
credentials or connect the synthetic stub to a real project. No scripts or
Playwright config were changed by this work. The visual file defines 24 new
candidate images and captures none until the owner runs it. Existing login
baselines will also differ after adding Forgot password; do not mask the new
link or relax thresholds to hide the difference.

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

The current Dashboard-first create/invite/disable/recovery process, Site URL
policy and Phase 5B templates are in section 8 above. The older instruction to
defer invitation completion is superseded by the authored Stage 5B pages, whose
browser/live behavior and visual acceptance still require owner verification.
Keep public sign-up disabled; no new environment setting or redirect design
from the abandoned sealed-flow proposal is required. Keep cleanup precautions
before account deletion and preserve the Stage 5A least-privilege boundaries.


## Phase 5C projects dashboard

Visit `/projects` directly or use Projects in the editor header. Sign-in defaults to `/projects`; explicit safe return targets are unchanged. The dashboard lists only the verified account's projects, newest updated first (ID ascending for ties), 20 per page through Load more. Each row uses a local placeholder, never a cloud thumbnail or local-file permission request.

New project creates an empty draft record and opens `/editor?project=<id>`. Creates an empty project. Your captions save automatically while you edit. Opening an owned project loads its saved document. Source metadata, when absent, reads Local source not attached. Rename uses the current row revision; a conflict preserves entered text and asks for refresh rather than overwriting another edit. Titles are 1-120 Unicode code points under the shared title rule; the maximum is 100 projects per account. A limit error stays inside the create dialog. There is no rate/idempotency receipt mechanism; the UI disables pending submissions and ignores re-entry.

Delete remains visibly disabled with its cleanup-safety explanation. Duplicate copies the stored captions and descriptive source summary into a fresh draft; cleanup-safe Delete remains deferred to 5F. There is no source-video upload, transcription start, thumbnail retention or cloud export from the dashboard. Leaving an owned editor via Projects or its logo warns only while changes are unsaved; the no-project editor keeps its existing caption-based warning. Stay or Escape keeps the user in the editor. The existing sign-out action remains unchanged; owned-editor exit handling is described below.

The applied Part 2A migration (owner-reported, not independently applied/verified by this agent) moves writes to authenticated create_owned_project and rename_owned_project RPCs and removes direct authenticated INSERT/UPDATE. Keep owner SELECT/RLS and direct DELETE denial. The existing tenant-isolation fixtures require their separately approved 5G transition before using them against that grant model.

Owner checklist: in the intended project's Data API settings, confirm project_private is absent from exposed schemas, including any role/database pgrst.db_schemas overrides. Review the Part 2A SELECT-only verification asset: the Stage 5D verification asset (`supabase/verification/phase5_stage_d_readonly.sql`) expects exactly three public wrappers and three private helpers to have authenticated EXECUTE; PUBLIC/anon have none, no other private function is authenticated-callable, helpers have the reviewed owner/empty search_path and independent auth.uid ownership checks, and there are no private-table browser grants. This checklist is written only; no Dashboard, SQL or CLI action was performed in Part 2B.

The functional projects spec and production-CSP projects visuals use isolated local Auth/project fixtures. They do not prove hosted RLS, RPC locking, grants or cleanup accounting. Existing runners inherit process env and Next loads .env.local automatically; the runners override public Supabase URL/key to the local stub. Runner hardening remains separate, and agents must not open real env files. New images and any tracked header differences need separate owner visual review; passing captures do not establish production readiness.

## Phase 5D owned document autosave (Part 2B-1)

An owned /editor?project=<id> loads through the session-backed document repository before mounting the editor. The exact empty sentinel opens a clean empty editor; a valid format-17 document opens with empty undo history. Unsupported/invalid saved data opens a read-only reason panel, never a fresh editable document over the stored content. The no-project /editor remains local, with no save indicator or persistence.

The indicator reports Saved, Saving, Unsaved changes, Offline, failure with Retry, Conflict, signed-out or an invalid title. Autosave observes committed caption state, a valid 1-120-code-point title and bounded descriptive metadata. It debounces 800ms after the latest committed edit/pointer interaction, coalesces edits and keeps one immutable write in flight with at most one pending snapshot. Selection/zoom and transient previews are excluded. Hydration and automatic source recovery do not save or rename a project. Explicit attachment may save filename/duration/dimensions/container from the existing probe; files, paths, handles, blobs, fingerprints and source/export bytes are never in the save request.

The document cap is 2 MiB UTF-8 JSON, with a 16 KiB HTTP envelope and 4 KiB metadata limit. SQL independently measures canonical JSONB text, so near-boundary payloads may be rejected without truncation. The current row revision drives atomic compare-and-swap, independently of format version 17. Network/503/uncertain writes retry the same snapshot and expected revision at most twice, after 1s and 3s; offline pauses them. On stale revision, an owned GET equal to the in-flight snapshot acknowledges a lost response; different saved content produces Conflict without overwriting the local draft. Reload latest requires explicit discard confirmation and fully reloads the page. 401/404/size/invalid/unsupported outcomes halt automatic writes with the draft kept in memory.

Only an untouched, never-saved empty sentinel may accept a replayed transcription result, checked at result arrival. A saved empty document is authoritative. Source reattachment is descriptive only; source identity/reconnect protection remains Stage 5E.

Beforeunload guards only unsaved owned work; pagehide/visibility loss starts a best-effort flush. This cannot guarantee delivery at tab/process/device shutdown. Part 2B-2 adds controlled Save and leave / Save and sign out, cancellation, local conflict copy/download, explicit transcription replacement and composition capture holds. Saved refers only to acknowledged committed Unicode caption/title/summary data; active legacy/IME composition holds snapshot capture until its existing Unicode commit boundary. There is no durable browser draft database, new cloud media/export storage or billing/quota feature. The existing sign-out action remains unchanged; owned-editor exit handling is described below.

The owner reports the Part 2A migration applied; this agent has not queried or applied it. Local mocked browser tests and SQL-text contracts do not prove hosted RLS, grants, locking, byte boundaries or production durability. Candidate persistence images remain pending owner visual review.

## Phase 5D controlled recovery and exits (Part 2B-2)

Conflict actions live in a full-width row below the TopBar, which retains the short Conflict label. Copy unsaved captions copies cue text in order; Download unsaved captions uses the existing Unicode SRT serializer, with a filesystem-safe <title>-unsaved.srt filename. Both read only the in-memory draft and never upload it. Reload latest still requires discard confirmation and fully reloads. Clipboard failure offers download instead.

Owned unsaved navigation offers Save and leave, Leave anyway and Stay. Save waits up to eight seconds through the existing single-flight queue, ignoring pointer holds but preserving composition holds; only an acknowledged clean generation navigates. Failure, conflict, signed-out and timeout stay in the editor with status and Leave anyway available. Stay cancels the navigation intent even if the pending save later succeeds. Best-effort pagehide delivery remains unchanged and is not guaranteed.

Owned unsaved sign-out offers Save and sign out, Sign out anyway and Stay. Stay or an unsuccessful save returns cancelled to the existing sign-out button, resetting pending without an error. Real sign-out first halts/aborts the coordinator and cancels timers; no subsequent PUT is dispatched. Local-editor and clean-owned sign-out go directly to the unchanged action. There is no durable draft or account cache. A previously dispatched save may already have reached the server; abort does not promise rollback.

Window pointer release/cancel/blur cannot strand a hold. Reconnect resets the retained flight's retry budget and sends it once immediately; subsequent bounded retries reuse its exact input/revision. Invalid reconciled server titles become Conflict. LegacyCaptionInput reports only typing/composition boundaries through a flag callback, with no additional per-keystroke serialization or render state. Its conversion/commit rules are unchanged.

A completed latest-job result that cannot safely auto-apply produces a dismissible once-per-job notice. Replace captions with transcription requires confirmation and uses the existing undoable application path; Cancel preserves the draft. Untouched empty sentinels keep the existing auto-apply rule, and saved-empty documents remain authoritative. Manual-timing review in the existing transcription path is preserved. No transcription route/executor/schema, document model, reducer, validator, renderer, exporter or media module changed. Live/hosted proof remains Stage 5G.

## Phase 5D 2B-2 follow-up

If the existing sign-out action throws, owned-editor persistence now resumes instead of remaining falsely signed out. It creates a fresh AbortController, ignores late responses from the aborted controller, retains any uncertain in-flight snapshot and expected revision, and resends that exact input through the existing 409 reconciliation path. Later edits resume autosaving; unsaved work restores beforeunload protection. Resume is only valid after a sign-out halt and is a no-op after disposal. Successful sign-out still stops future writes, and abort never promises that a dispatched write was rolled back.

Save and leave / Save and sign out now wait through the existing 1s/3s retry waits rather than treating their temporary Save failed label as final. Failure settles the waiter when halted/exhausted, offline or title-invalid; the existing timeout still bounds waiting, and writes remain single-flight. An active composition returns composing and shows Finish typing, then try again. No extra capture/serialization was added to observe or typing flags.

Editor confirm button rows wrap with token spacing, preserving order and handlers. Sign-out confirmation now says Some changes are not saved yet. Sign out anyway?; navigation retains Leave anyway? copy. ProjectSaveStatus currently has no reload dialog; recovery confirmation remains in ProjectConflictPanel. Hosted/live guarantees and unload durability limits are unchanged.

## Phase 5D Duplicate owned project (Part 2C)

Duplicate on a dashboard card asks for confirmation, then inserts the returned copy at the top without a list refetch or editor navigation. Cancel sends no request. A pending confirmation dispatches once, disables that card and confirm action, and reports errors inside the dialog. Success announces Created followed by the server-derived title. Source video and transcription jobs are not copied, and Delete stays disabled.

The new helper/public wrapper pair uses the same per-owner transaction advisory lock as Create. It checks auth and source ownership before counting the shared 100-project cap, so missing/foreign IDs never disclose cap state. Malformed, missing and foreign IDs share the generic 404. Input is absent or an empty JSON object; the browser never supplies a copy title, document, owner or revision. No automatic client retries, idempotency receipts or new rate/quota feature is introduced.

Copyable content is exactly the legacy empty sentinel ({} and NULL schema) or a current schema-17 document with matching numeric version and at most 2 MiB of PostgreSQL JSONB text. Unsupported versions/shapes or oversized current content return This project's content can't be duplicated. This is the requested coarse SQL check, not an additional deep semantic decoder. Title derivation uses PostgreSQL code points: at most the first 113, trimming trailing whitespace when truncated, then appending ' (copy)'. Existing copy suffixes may repeat; duplicate titles are allowed. The server response is authoritative.

Only caption_document, document_schema_version and bounded source_metadata are copied. The new owner is auth.uid(), version is 1, status is draft, source_fingerprint is NULL and timestamps are defaults; no jobs, media, cleanup/accounting state, source handles, export bytes or unsaved editor state are copied. No editor/autosave/transcription code changes.

The owner applies 20261028100000_phase5_stage_d_project_duplicate.sql; this agent has NOT applied or executed it. It adds exactly two functions with signature-scoped authenticated EXECUTE and no browser table grants, and fingerprints the six existing RPC bodies to fail closed on drift. The new SELECT-only phase5_stage_d_duplicate_readonly.sql reports eight exact callable signatures, owner/security/search_path, unexpected private executors, existing-body fingerprints, table/column ACLs, policies and schema exposure settings. project_private must stay outside Data API exposed schemas. Existing migrations, RPC files, ACLs and policies are untouched. Mock/static evidence cannot prove deployed SQL syntax/runtime, effective grants, locking, cap concurrency or tenant isolation; these remain owner/5G checks.


## Stage 5F F2: deletion worker and checked ops report

F1 is owner-reported applied and verified; this agent did not verify hosted state. F2 source is offline-validated only. Dashboard Delete stays disabled. DELETE `/api/projects/:id` accepts JSON `{expectedRevision}` and returns an owned `{state,revision,purgeAfter}` receipt (202 deleting, 200 deleted/purged); GET `/api/projects/:id/deletion` reconciles that receipt. Requests use session RPCs, generic not-found responses and no-store headers. No raw cascading DELETE is used.

The existing hourly Edge cleanup first expires/claims jobs and awaits every Storage removal plus cleanup acknowledgement. It captures the pass completion time, reads `project_deletion_ops().sample_ids` (oldest 100), filters due tombstones through trusted `projects` reads, and submits at most four batches of 25 to `purge_deleted_projects`. The captured time is never moved backwards to the pass start or advanced to a future time. Database clock skew or RPC errors fail closed. Missing/locked rows are skipped; BARRIER_PENDING waits; INVARIANT_BLOCKED reports failure. A limited pass can leave work for the next hourly run; SQL still refuses purge with outstanding paths, claims, accounting, jobs or catalog objects. A successful run is not a claim that the entire backlog is empty.

Safe history now records bounded purge counters alongside Storage counters; no paths, tokens, raw exceptions or titles. Partial failure returns HTTP 503 with `success:false`. History insertion error or throw also returns 503 and `CLEANUP_HISTORY_WRITE_FAILED`, retaining successful work counts in the response. Early expiry/claim failure returns 500 and explicitly reports whether failure history was recorded. A failed history write cannot be durably recorded in the same unavailable history table: inspect the invocation response/platform health, not just stored history. These are operational flags, not delivered alerts.

Owner and designated backup: run the following read-only query daily, during rollout, and during incidents in the privileged SQL editor. Assign named operators before release. It calls the service-only ops wrapper and uses owner-only ledger access for purge-relative age and five-failure thresholds (the ops DTO does not expose aged overdue-barrier counts or failure counts). Do not grant that ledger to service_role or browsers. Query authored only; NOT RUN by this agent.

```sql
WITH ops AS (SELECT public.project_deletion_ops() AS report),
last_edge AS (
  SELECT h.executed_at, h.status FROM public.cleanup_run_history h
  WHERE h.job_type = 'edge_storage_cleanup'
  ORDER BY h.executed_at DESC, h.id DESC LIMIT 1
), barrier_delays AS (
  SELECT count(*) FILTER (WHERE d.purge_after < now()-interval '2 hours') AS delayed,
    count(*) FILTER (WHERE d.purge_after < now()-interval '24 hours') AS critical
  FROM project_private.project_deletions d WHERE d.state = 'deleting'
), failures AS (
  SELECT count(*) AS five_failure_projects
  FROM project_private.project_deletions d
  WHERE d.state <> 'purged' AND d.failure_count >= 5
), storage_failures AS (
  SELECT count(*) AS five_failure_jobs FROM public.transcription_jobs j
  WHERE j.cleanup_pending AND j.cleanup_attempt_count >= 5
)
SELECT ops.report,
  (ops.report->>'overdue_barrier')::bigint > 0 AND barrier_delays.delayed > 0 AS deletion_delayed_2h,
  barrier_delays.critical > 0 AS deletion_critical_24h,
  (ops.report->>'blocked')::bigint > 0 AS blocked_investigate,
  failures.five_failure_projects > 0 AS repeated_purge_failures_investigate,
  failures.five_failure_projects, storage_failures.five_failure_jobs,
  (SELECT e.executed_at FROM last_edge e) AS last_edge_at,
  NOT EXISTS (SELECT 1 FROM last_edge e WHERE e.executed_at >= now()-interval '2 hours') AS heartbeat_delayed_2h,
  NOT EXISTS (SELECT 1 FROM last_edge e WHERE e.executed_at >= now()-interval '24 hours') AS heartbeat_critical_24h,
  (SELECT e.status FROM last_edge e) AS last_edge_status
FROM ops CROSS JOIN barrier_delays CROSS JOIN failures CROSS JOIN storage_failures;
```

Deletion-delay thresholds are measured against purge_after, not requested_at: delayed means overdue_barrier > 0 with at least one deleting project more than 2 hours past its purge_after; critical means more than 24 hours past purge_after. A positive overdue_barrier count alone is not an alert. The raw ops report's over_two_hours and over_24_hours are request-age diagnostics and must NOT drive these alerts. Projects with jobs normally remain deleting through their upload-slot barrier (over two hours at the repository default) plus the five-minute margin; that expected wait is not a deletion-delay alert. Projects with zero jobs are immediately eligible and normally purge on the next hourly worker run, subject to the bounded batch, invariants and successful worker execution. Heartbeat age is a separate worker-health check and is unchanged.

Expected: no owner/accounting anomalies or purged-with-project rows; no purge-relative 2h delayed or 24h critical flags. blocked > 0 means investigate; five repeated purge failures (failure_count >= 5) means investigate, as do five Storage cleanup failures. Investigate failed/absent history and blocked invariants; never bypass guards or erase cleanup rows to make the report green. Existing storage-budget warning policy remains 80% warning / below 70% recovery. No quota change, pruning, scheduler or notification sender is introduced. **Delivered email alerts remain an open release gate.**

Owner proof order: deploy the reviewed Edge function; issue a session-authenticated console DELETE for a throwaway owned project with its expected revision; confirm hiding, stale saves rejected, identical retry receipt and status; observe post-barrier Storage acknowledgement and purged receipt; run the provider signed-upload expiry/delayed-mint race test. Do not enable Delete until the timing proof and broader 5G live checks pass. The post-mint server check narrows disclosure races but cannot atomically revoke a capability or prove the five-minute margin sufficient.


## Stage 5F F3: gated deletion interface (offline implementation)

`lib/projects/projectDeleteFlag.ts` now sets `PROJECT_DELETE_ENABLED = true` following owner approval on 2026-10-29 and the owner-reported live purge proof (request ids 632 and 636). Dashboard Delete is enabled. No migration, API route file, worker or auth implementation changed in F3.

With the gate enabled, Delete sends the card's current revision to `DELETE /api/projects/:id`. A validated 202/200 receipt removes the card and reports "Project deleted. Cleanup continues in the background." A 404 removes an already-unavailable card without claiming deletion. A 409 keeps the card and requests a refresh; 503/network/offline allow retry; 500 shows the generic support message. The confirmation explains permanent loss, transcription cancellation, the untouched local video file and background temporary-audio cleanup. Cancel is the default focused action. Deleting projects still count toward the existing cap until cleanup finishes; cap logic is unchanged.

An open editor stops saves/retries on any observed project 404 (including non-JSON responses), retains the draft and checks the owned deletion-status endpoint. A valid deleting/deleted/purged receipt says "This project was deleted"; missing, failed or unavailable receipts stay generic. Copy draft and Download draft use the existing conflict recovery behavior; Back to projects leaves without recreating/rebasing. No state claims physical purge. There is no real-time server subscription: a different device's deletion is observed on the next relevant request, while a same-origin local notice is rechecked against the owned status endpoint.

Confirmed deletion clears only `sourceHandleKey(accountId, projectId)` through the existing store API and releases that editor generation's accepted media. Recovery probes and delayed handle writes are fenced. A generic 404, session invalidation, failed sign-out or Stay does not erase handles. Local files, other projects/accounts, legacy keys and account-wide storage are not deleted by this path. Local storage failures remain possible and require real-browser acceptance.

The production constant is now the only server-page switch; the `PLAYWRIGHT_TEST` / `PROJECT_DELETE_TEST_ENABLED` deletion override has been removed. Mocked browser specs read that constant directly, with no environment opt-in. Explicit flag-off coverage uses the existing `deleteEnabled={false}` component prop in Vitest; the conditional flag-off browser case is retained but skips while production is enabled. Run `tests/project-deletion.spec.ts` and `tests/project-deletion-candidates.spec.ts`; the latter writes fresh unstaged captures under `tests/project-deletion-visual-candidates/delete-enabled/`, preserving the owner-tracked candidates and every baseline. Existing runners load `.env.local` automatically; this agent did not open/read/print any env file, and the runners use the local Auth stub's URL/key.

Real cross-tab delivery, native stored-file handles, hosted authorization/RLS and physical purge timing are not established by mocks. F3 authoring does not apply SQL, invoke/deploy the worker, schedule cleanup, enable the production gate or push commits.
