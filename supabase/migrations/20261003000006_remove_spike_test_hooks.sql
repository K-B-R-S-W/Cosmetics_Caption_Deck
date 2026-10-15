-- Migration 20261003000006: Remove spike-only test hooks and restore clean parameterless signatures

-- 1. Drop existing overloaded signatures
drop function if exists public.recover_stale_leases(boolean);
drop function if exists public.recover_stale_leases();

drop function if exists public.trigger_cleanup_edge_function(boolean);
drop function if exists public.trigger_cleanup_edge_function();

-- 2. Recreate public.recover_stale_leases() without test hooks
create or replace function public.recover_stale_leases()
returns integer
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  v_recovered_count integer := 0;
  r record;
begin
  for r in
    select id, owner_id, expected_audio_bytes, created_at
    from public.transcription_jobs
    where status = 'processing'
      and lease_expiry < now()
    for update
  loop
    update public.transcription_jobs
    set status = 'timed_out',
        error_code = 'LEASE_TIMEOUT',
        updated_at = now()
    where id = r.id;

    update public.user_usage_daily
    set reserved_count = greatest(0, reserved_count - 1),
        reserved_audio_bytes = greatest(0, reserved_audio_bytes - r.expected_audio_bytes),
        updated_at = now()
    where user_id = r.owner_id
      and usage_date = (r.created_at at time zone 'utc')::date;

    v_recovered_count := v_recovered_count + 1;
  end loop;

  for r in
    select id, owner_id, expected_audio_bytes, created_at
    from public.transcription_jobs
    where status in ('reserved', 'uploading')
      and created_at < now() - interval '1 hour'
    for update
  loop
    update public.transcription_jobs
    set status = 'timed_out',
        error_code = 'UPLOAD_TIMEOUT',
        updated_at = now()
    where id = r.id;

    update public.user_usage_daily
    set reserved_count = greatest(0, reserved_count - 1),
        reserved_audio_bytes = greatest(0, reserved_audio_bytes - r.expected_audio_bytes),
        updated_at = now()
    where user_id = r.owner_id
      and usage_date = (r.created_at at time zone 'utc')::date;

    v_recovered_count := v_recovered_count + 1;
  end loop;

  insert into public.cleanup_run_history (
    job_type,
    status,
    items_processed,
    error_details,
    executed_at
  ) values (
    'lease_recovery',
    'completed',
    v_recovered_count,
    null,
    clock_timestamp()
  );

  return v_recovered_count;
exception when others then
  insert into public.cleanup_run_history (
    job_type,
    status,
    items_processed,
    error_details,
    executed_at
  ) values (
    'lease_recovery',
    'failed',
    0,
    jsonb_build_object('error', SQLERRM),
    clock_timestamp()
  );
  return -1;
end;
$$;

-- 3. Recreate public.trigger_cleanup_edge_function() without test hooks
create or replace function public.trigger_cleanup_edge_function()
returns bigint
language plpgsql
security definer
set search_path = public, vault, pg_catalog, pg_temp
as $$
declare
  v_url text;
  v_key text;
  v_missing jsonb := '[]'::jsonb;
  v_headers jsonb;
  v_body jsonb := '{}'::jsonb;
  v_request_id bigint;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'cleanup_function_url' limit 1;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'cleanup_function_key' limit 1;

  if v_url is null then
    v_missing := v_missing || jsonb_build_array('cleanup_function_url');
  end if;

  if v_key is null then
    v_missing := v_missing || jsonb_build_array('cleanup_function_key');
  end if;

  if jsonb_array_length(v_missing) > 0 then
    insert into public.cleanup_run_history (
      job_type,
      status,
      items_processed,
      error_details,
      executed_at
    ) values (
      'edge_storage_cleanup',
      'failed',
      0,
      jsonb_build_object(
        'error', 'MISSING_VAULT_SECRET',
        'missing', v_missing
      ),
      clock_timestamp()
    );
    return -1;
  end if;

  v_headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || v_key
  );

  select net.http_post(
    url := v_url,
    headers := v_headers,
    body := v_body
  ) into v_request_id;

  return v_request_id;
end;
$$;

-- 4. Re-apply role permissions
revoke all on function public.recover_stale_leases() from public, anon, authenticated;
grant execute on function public.recover_stale_leases() to service_role;

revoke all on function public.trigger_cleanup_edge_function() from public, anon, authenticated;
grant execute on function public.trigger_cleanup_edge_function() to service_role;

notify pgrst, 'reload schema';
