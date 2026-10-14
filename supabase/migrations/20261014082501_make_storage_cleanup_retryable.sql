-- Durable, retryable Storage cleanup state. The transcription attempt counter
-- remains separate from cleanup attempts.
alter table public.transcription_jobs
  add column if not exists cleanup_pending boolean not null default false,
  add column if not exists cleanup_attempt_count integer not null default 0,
  add column if not exists cleanup_last_error_code text,
  add column if not exists cleanup_next_attempt_at timestamptz,
  add column if not exists cleanup_operator_alert boolean not null default false,
  add column if not exists cleanup_claim_token uuid,
  add column if not exists cleanup_claimed_until timestamptz;

alter table public.transcription_jobs
  alter column audio_path drop not null;

alter table public.transcription_jobs
  drop constraint if exists transcription_jobs_active_audio_path_check;
alter table public.transcription_jobs
  add constraint transcription_jobs_active_audio_path_check
  check (
    status not in ('reserved', 'uploading', 'queued', 'processing')
    or audio_path is not null
  );

alter table public.transcription_jobs
  drop constraint if exists transcription_jobs_cleanup_attempt_count_check;
alter table public.transcription_jobs
  add constraint transcription_jobs_cleanup_attempt_count_check
  check (cleanup_attempt_count >= 0);

alter table public.transcription_jobs
  drop constraint if exists transcription_jobs_cleanup_error_code_check;
alter table public.transcription_jobs
  add constraint transcription_jobs_cleanup_error_code_check
  check (
    cleanup_last_error_code is null
    or cleanup_last_error_code in (
      'STORAGE_DELETE_FAILED',
      'STORAGE_DELETE_EXCEPTION',
      'STORAGE_STATE_UPDATE_FAILED'
    )
  );

alter table public.transcription_jobs
  drop constraint if exists transcription_jobs_cleanup_pending_state_check;
alter table public.transcription_jobs
  add constraint transcription_jobs_cleanup_pending_state_check
  check (
    not cleanup_pending
    or (audio_path is not null and cleanup_next_attempt_at is not null)
  );

-- Reconcile legacy expired rows. Storage deletion is idempotent, so rows whose
-- objects were already removed will be confirmed and cleared by the new worker;
-- rows affected by the old lost-failure bug will finally be retried.
update public.transcription_jobs
set cleanup_pending = true,
    cleanup_next_attempt_at = clock_timestamp(),
    cleanup_claim_token = null,
    cleanup_claimed_until = null,
    updated_at = clock_timestamp()
where status = 'expired'
  and audio_path is not null
  and not cleanup_pending;

create index if not exists idx_transcription_jobs_cleanup_due
  on public.transcription_jobs (cleanup_next_attempt_at, created_at)
  where cleanup_pending;

-- Preserve the legacy signature used by the currently deployed Edge Function.
-- This function only performs the active-to-expired transition and releases
-- quota once. Deletion attempts are handled by the claim/mark RPCs below.
create or replace function public.cleanup_expired_jobs(p_batch_size integer default 50)
returns table (
  cleaned_job_id uuid,
  audio_path_to_delete text,
  previous_status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select
      tj.id,
      tj.audio_path,
      tj.owner_id,
      tj.expected_audio_bytes,
      tj.created_at,
      tj.status
    from public.transcription_jobs as tj
    where tj.status in ('reserved', 'uploading', 'queued')
      and (tj.expires_at < clock_timestamp() or tj.created_at < clock_timestamp() - interval '1 hour')
    order by tj.created_at asc
    limit greatest(1, least(coalesce(p_batch_size, 50), 100))
    for update skip locked
  loop
    cleaned_job_id := r.id;
    audio_path_to_delete := r.audio_path;
    previous_status := r.status;

    update public.transcription_jobs
    set status = 'expired',
        cleanup_pending = true,
        cleanup_attempt_count = 0,
        cleanup_last_error_code = null,
        cleanup_next_attempt_at = clock_timestamp(),
        cleanup_operator_alert = false,
        cleanup_claim_token = null,
        cleanup_claimed_until = null,
        updated_at = clock_timestamp()
    where id = r.id;

    update public.user_usage_daily
    set reserved_count = greatest(0, reserved_count - 1),
        reserved_audio_bytes = greatest(
          0,
          reserved_audio_bytes - coalesce(r.expected_audio_bytes, 0)
        ),
        updated_at = clock_timestamp()
    where user_id = r.owner_id
      and usage_date = (r.created_at at time zone 'utc')::date;

    return next;
  end loop;
end;
$$;

create or replace function public.claim_pending_storage_cleanup(
  p_batch_size integer default 50,
  p_claim_seconds integer default 300
)
returns table (
  cleanup_job_id uuid,
  audio_path_to_delete text,
  claim_token uuid,
  cleanup_attempt_count integer
)
language sql
security definer
set search_path = ''
as $$
  with candidates as materialized (
    select tj.id
    from public.transcription_jobs as tj
    where tj.cleanup_pending
      and tj.audio_path is not null
      and tj.cleanup_next_attempt_at <= clock_timestamp()
      and (
        tj.cleanup_claimed_until is null
        or tj.cleanup_claimed_until <= clock_timestamp()
      )
    order by tj.cleanup_next_attempt_at asc, tj.created_at asc
    limit greatest(1, least(coalesce(p_batch_size, 50), 100))
    for update skip locked
  )
  update public.transcription_jobs as tj
  set cleanup_claim_token = gen_random_uuid(),
      cleanup_claimed_until = clock_timestamp()
        + make_interval(secs => greatest(30, least(coalesce(p_claim_seconds, 300), 900))),
      updated_at = clock_timestamp()
  from candidates
  where tj.id = candidates.id
  returning
    tj.id,
    tj.audio_path,
    tj.cleanup_claim_token,
    tj.cleanup_attempt_count;
$$;

create or replace function public.mark_storage_cleanup_succeeded(
  p_job_id uuid,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated boolean := false;
begin
  update public.transcription_jobs
  set cleanup_pending = false,
      cleanup_last_error_code = null,
      cleanup_next_attempt_at = null,
      cleanup_operator_alert = false,
      cleanup_claim_token = null,
      cleanup_claimed_until = null,
      audio_path = null,
      updated_at = clock_timestamp()
  where id = p_job_id
    and cleanup_pending
    and cleanup_claim_token = p_claim_token;

  v_updated := found;
  return v_updated;
end;
$$;

create or replace function public.mark_storage_cleanup_failed(
  p_job_id uuid,
  p_claim_token uuid,
  p_error_code text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_error_code text;
  v_updated boolean := false;
begin
  v_error_code := case
    when p_error_code in (
      'STORAGE_DELETE_FAILED',
      'STORAGE_DELETE_EXCEPTION',
      'STORAGE_STATE_UPDATE_FAILED'
    ) then p_error_code
    else 'STORAGE_DELETE_FAILED'
  end;

  update public.transcription_jobs
  set cleanup_attempt_count = cleanup_attempt_count + 1,
      cleanup_last_error_code = v_error_code,
      cleanup_next_attempt_at = clock_timestamp() + make_interval(
        secs => least(
          3600,
          (60 * power(2, least(cleanup_attempt_count, 6)))::integer
        )
      ),
      cleanup_operator_alert = cleanup_operator_alert or cleanup_attempt_count + 1 >= 5,
      cleanup_claim_token = null,
      cleanup_claimed_until = null,
      updated_at = clock_timestamp()
  where id = p_job_id
    and cleanup_pending
    and cleanup_claim_token = p_claim_token;

  v_updated := found;
  return v_updated;
end;
$$;

alter function public.cleanup_expired_jobs(integer) owner to postgres;
alter function public.claim_pending_storage_cleanup(integer, integer) owner to postgres;
alter function public.mark_storage_cleanup_succeeded(uuid, uuid) owner to postgres;
alter function public.mark_storage_cleanup_failed(uuid, uuid, text) owner to postgres;

revoke all on function public.cleanup_expired_jobs(integer) from public, anon, authenticated;
revoke all on function public.claim_pending_storage_cleanup(integer, integer) from public, anon, authenticated;
revoke all on function public.mark_storage_cleanup_succeeded(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mark_storage_cleanup_failed(uuid, uuid, text) from public, anon, authenticated;

grant execute on function public.cleanup_expired_jobs(integer) to service_role;
grant execute on function public.claim_pending_storage_cleanup(integer, integer) to service_role;
grant execute on function public.mark_storage_cleanup_succeeded(uuid, uuid) to service_role;
grant execute on function public.mark_storage_cleanup_failed(uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';
