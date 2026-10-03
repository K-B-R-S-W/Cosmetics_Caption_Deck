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
3. If Vercel Deployment Protection is active on Preview, configure:
   - `VERCEL_AUTOMATION_BYPASS_SECRET`: `<YOUR_AUTOMATION_BYPASS_SECRET>`
