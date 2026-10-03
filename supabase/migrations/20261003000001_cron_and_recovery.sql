create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

alter table public.transcription_jobs drop constraint if exists transcription_jobs_status_check;
alter table public.transcription_jobs add constraint transcription_jobs_status_check
  check (status in ('reserved', 'uploading', 'queued', 'processing', 'completed', 'failed', 'expired', 'timed_out'));

create table if not exists public.cleanup_run_history (
  id uuid primary key default gen_random_uuid(),
  job_type text not null,
  status text not null check (status in ('running', 'completed', 'failed')),
  items_processed int not null default 0,
  error_details jsonb,
  executed_at timestamptz not null default now()
);

create index if not exists idx_cleanup_run_history_executed_at on public.cleanup_run_history(executed_at desc);

alter table public.cleanup_run_history enable row level security;

create or replace function public.upsert_vault_secret(p_name text, p_secret text, p_description text default null)
returns uuid
language plpgsql
security definer
set search_path = public, vault, pg_catalog
as $$
declare
  v_id uuid;
begin
  select id into v_id from vault.secrets where name = p_name limit 1;
  if v_id is not null then
    delete from vault.secrets where id = v_id;
  end if;
  return vault.create_secret(p_secret, p_name, coalesce(p_description, p_name));
end;
$$;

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
    now()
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
    now()
  );
  return -1;
end;
$$;

create or replace function public.cleanup_expired_jobs(p_batch_size integer default 50)
returns table (
  cleaned_job_id uuid,
  audio_path_to_delete text,
  previous_status text
)
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
declare
  r record;
begin
  for r in
    select id, audio_path, owner_id, expected_audio_bytes, created_at, status
    from public.transcription_jobs
    where (
      (status in ('reserved', 'uploading', 'queued') and (expires_at < now() or created_at < now() - interval '1 hour'))
      or status = 'expired'
    )
    and status not in ('completed', 'failed', 'timed_out')
    order by created_at asc
    limit p_batch_size
    for update skip locked
  loop
    cleaned_job_id := r.id;
    audio_path_to_delete := r.audio_path;
    previous_status := r.status;

    update public.transcription_jobs
    set status = 'expired',
        updated_at = now()
    where id = r.id;

    if r.status in ('reserved', 'uploading', 'queued') then
      update public.user_usage_daily
      set reserved_count = greatest(0, reserved_count - 1),
          reserved_audio_bytes = greatest(0, reserved_audio_bytes - coalesce(r.expected_audio_bytes, 0)),
          updated_at = now()
      where user_id = r.owner_id
        and usage_date = (r.created_at at time zone 'utc')::date;
    end if;

    return next;
  end loop;
end;
$$;

create or replace function public.trigger_cleanup_edge_function(p_force_failure boolean default false)
returns bigint
language plpgsql
security definer
set search_path = public, extensions, vault, pg_catalog, pg_temp
as $$
declare
  v_url text;
  v_key text;
  v_headers jsonb;
  v_body jsonb;
  v_request_id bigint;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'cleanup_function_url' limit 1;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'cleanup_function_key' limit 1;

  if v_url is null or v_key is null then
    return null;
  end if;

  v_headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || v_key
  );

  if p_force_failure then
    v_headers := v_headers || jsonb_build_object('x-force-failure', 'true');
    v_body := jsonb_build_object('forceFailure', true);
  else
    v_body := jsonb_build_object('forceFailure', false);
  end if;

  select extensions.net.http_post(
    url := v_url,
    headers := v_headers,
    body := v_body
  ) into v_request_id;

  return v_request_id;
end;
$$;

revoke all on function public.upsert_vault_secret(text, text, text) from public, anon, authenticated;
revoke all on function public.recover_stale_leases() from public, anon, authenticated;
revoke all on function public.cleanup_expired_jobs(integer) from public, anon, authenticated;
revoke all on function public.trigger_cleanup_edge_function(boolean) from public, anon, authenticated;

grant execute on function public.upsert_vault_secret(text, text, text) to service_role;
grant execute on function public.recover_stale_leases() to service_role;
grant execute on function public.cleanup_expired_jobs(integer) to service_role;
grant execute on function public.trigger_cleanup_edge_function(boolean) to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'recover-stale-leases') then
    perform cron.unschedule('recover-stale-leases');
  end if;
  if exists (select 1 from cron.job where jobname = 'hourly-audio-cleanup') then
    perform cron.unschedule('hourly-audio-cleanup');
  end if;
end $$;

select cron.schedule('recover-stale-leases', '*/5 * * * *', 'select public.recover_stale_leases();');
select cron.schedule('hourly-audio-cleanup', '0 * * * *', 'select public.trigger_cleanup_edge_function();');
