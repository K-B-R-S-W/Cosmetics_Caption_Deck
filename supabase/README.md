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

## 4. Vercel Preview Environment (`SPIKE_SECRET`)

The Platform Spike executor route (`/api/transcribe/executor`) is strictly disabled in Production (`process.env.VERCEL_ENV === "production"`).

In your Vercel Project Settings:
1. Navigate to **Settings** -> **Environment Variables**.
2. Add `SPIKE_SECRET`:
   - Value: `<YOUR_RANDOM_SPIKE_SECRET>`
   - Environments: **Preview** only (uncheck Production and Development).
3. Add `GEMINI_MODEL` for Preview with an allowlisted model identifier. The
   default is `gemini-3.1-pro-preview` when the variable is absent or invalid.
4. If Vercel Deployment Protection is active on Preview, configure:
   - `VERCEL_AUTOMATION_BYPASS_SECRET`: `<YOUR_AUTOMATION_BYPASS_SECRET>`

`SPIKE_SECRET` must never be enabled for the Production environment. The
executor also rejects requests when `VERCEL_ENV` is `production`.

To switch the spike model, change `GEMINI_MODEL` in the Vercel Preview
environment to an allowlisted value and redeploy the Preview. The executor
never accepts a model from its request body. Keep the deployed model and the
model reported by the five-fixture gate together in the evidence record.

---

## 5. Explicit live-test opt-ins

Plain `npm test` does not opt in to database, Storage, or deployed executor
tests. Live tests run only when their flags have the exact value `1`:

- `RUN_LIVE_DB_TESTS=1` enables the Supabase database and Storage suites.
- `RUN_PLATFORM_SPIKE=1` enables the paid five-fixture executor gate, and only
  when `RUN_LIVE_DB_TESTS=1` is also set.

Other values, including `true`, `yes`, and `01`, do not opt in. The database
suite reads these local variable names when opted in:
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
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
