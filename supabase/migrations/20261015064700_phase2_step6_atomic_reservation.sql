-- Phase 2 Step 6: atomic transcription reservation and server-issued upload
-- capability support. This migration does not delete Storage objects.

create table if not exists public.transcription_reservation_config (
  singleton boolean primary key default true check (singleton),
  storage_allocation_bytes bigint not null check (storage_allocation_bytes > 0),
  storage_budget_bytes bigint not null check (
    storage_budget_bytes > 0
    and storage_budget_bytes <= storage_allocation_bytes
  ),
  audio_byte_ceiling bigint not null check (
    audio_byte_ceiling > 0
    and audio_byte_ceiling < 50000000
  ),
  rate_limit_count integer not null check (rate_limit_count > 0),
  rate_limit_window_seconds integer not null check (rate_limit_window_seconds > 0),
  daily_job_limit integer check (daily_job_limit is null or daily_job_limit > 0),
  daily_audio_byte_limit bigint check (
    daily_audio_byte_limit is null or daily_audio_byte_limit > 0
  ),
  active_upload_slot_seconds integer not null check (active_upload_slot_seconds > 7200),
  orphan_retention_seconds integer not null check (
    orphan_retention_seconds > active_upload_slot_seconds
  ),
  updated_at timestamptz not null default clock_timestamp()
);

insert into public.transcription_reservation_config (
  singleton,
  storage_allocation_bytes,
  storage_budget_bytes,
  audio_byte_ceiling,
  rate_limit_count,
  rate_limit_window_seconds,
  daily_job_limit,
  daily_audio_byte_limit,
  active_upload_slot_seconds,
  orphan_retention_seconds
)
values (
  true,
  1000000000,
  800000000,
  16777216,
  5,
  60,
  null,
  null,
  8100,
  82800
)
on conflict (singleton) do nothing;

alter table public.transcription_reservation_config enable row level security;
revoke all on table public.transcription_reservation_config from public, anon, authenticated;
grant select on table public.transcription_reservation_config to service_role;

create table if not exists public.transcription_storage_capacity (
  singleton boolean primary key default true check (singleton),
  reserved_bytes bigint not null default 0 check (reserved_bytes >= 0),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.transcription_storage_capacity enable row level security;
revoke all on table public.transcription_storage_capacity from public, anon, authenticated;
grant select on table public.transcription_storage_capacity to service_role;

create table if not exists public.transcription_reservation_attempts (
  id bigint generated always as identity primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  attempted_at timestamptz not null default clock_timestamp()
);

create index if not exists idx_transcription_reservation_attempts_owner_time
  on public.transcription_reservation_attempts (owner_id, attempted_at desc);

alter table public.transcription_reservation_attempts enable row level security;
revoke all on table public.transcription_reservation_attempts from public, anon, authenticated;
grant select on table public.transcription_reservation_attempts to service_role;

alter table public.transcription_jobs
  add column if not exists idempotency_key uuid,
  add column if not exists upload_deadline_at timestamptz,
  add column if not exists storage_reserved_bytes bigint not null default 0,
  add column if not exists storage_budget_released_at timestamptz;

alter table public.transcription_jobs
  drop constraint if exists transcription_jobs_storage_reserved_bytes_check;
alter table public.transcription_jobs
  add constraint transcription_jobs_storage_reserved_bytes_check
  check (storage_reserved_bytes >= 0);

create unique index if not exists idx_transcription_jobs_owner_idempotency
  on public.transcription_jobs (owner_id, idempotency_key)
  where idempotency_key is not null;

-- Initial capacity is conservative: count the bytes already present in the
-- private bucket, plus one full reservation ceiling for an active legacy job
-- whose path does not yet exist in Storage. Run the Step 6 read-only legacy
-- object query before applying this migration and investigate any rows.
insert into public.transcription_storage_capacity (singleton, reserved_bytes)
select
  true,
  coalesce((
    select sum(
      case
        when coalesce(so.metadata ->> 'size', '') ~ '^[0-9]+$'
          then (so.metadata ->> 'size')::bigint
        else 0
      end
    )
    from storage.objects as so
    where so.bucket_id = 'transcription-audio'
  ), 0)
  + coalesce((
    select count(*) * 16777216::bigint
    from public.transcription_jobs as tj
    where tj.status in ('reserved', 'uploading', 'queued', 'processing')
      and tj.audio_path is not null
      and not exists (
        select 1
        from storage.objects as so
        where so.bucket_id = 'transcription-audio'
          and so.name = tj.audio_path
      )
  ), 0)
on conflict (singleton) do nothing;

-- Signed uploads must be WAV and cannot exceed the same 16 MiB ceiling used
-- by the reservation transaction.
update storage.buckets
set public = false,
    file_size_limit = 16777216,
    allowed_mime_types = array['audio/wav']
where id = 'transcription-audio';

-- Owners retain a safe read surface through RLS, but internal paths, cleanup
-- claims, leases, and capacity-accounting fields are no longer selectable.
revoke select on table public.transcription_jobs from public, anon, authenticated;
grant select (
  id,
  owner_id,
  project_id,
  expected_audio_bytes,
  actual_audio_bytes,
  status,
  model,
  attempt_count,
  error_code,
  requested_at,
  uploaded_at,
  started_at,
  completed_at,
  expires_at,
  created_at,
  updated_at,
  upload_deadline_at
) on public.transcription_jobs to authenticated;

create or replace function public.reserve_transcription_job(
  p_user_id uuid,
  p_project_id uuid,
  p_expected_audio_bytes bigint,
  p_idempotency_key uuid,
  p_model text
)
returns table (
  outcome_code text,
  reserved_job_id uuid,
  reserved_project_id uuid,
  reserved_audio_path text,
  reserved_expected_audio_bytes bigint,
  reserved_status text,
  reserved_upload_deadline_at timestamptz,
  reserved_expires_at timestamptz,
  replayed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_config public.transcription_reservation_config%rowtype;
  v_existing public.transcription_jobs%rowtype;
  v_active public.transcription_jobs%rowtype;
  v_usage public.user_usage_daily%rowtype;
  v_capacity public.transcription_storage_capacity%rowtype;
  v_job_id uuid;
  v_path text;
  v_attempts integer;
begin
  if p_user_id is null
    or p_project_id is null
    or p_idempotency_key is null
    or p_expected_audio_bytes is null
    or p_expected_audio_bytes <= 0
    or p_model is null
    or btrim(p_model) = '' then
    outcome_code := 'INVALID_REQUEST';
    replayed := false;
    return next;
    return;
  end if;

  -- Serializes all reservations and same-key replays for one user.
  perform 1
  from public.profiles as p
  where p.id = p_user_id
  for update;

  if not found then
    outcome_code := 'PROJECT_NOT_FOUND';
    replayed := false;
    return next;
    return;
  end if;

  select tj.*
  into v_existing
  from public.transcription_jobs as tj
  where tj.owner_id = p_user_id
    and tj.idempotency_key = p_idempotency_key
  for update;

  if found then
    if v_existing.project_id = p_project_id
      and v_existing.expected_audio_bytes = p_expected_audio_bytes
      and v_existing.model = p_model
      and v_existing.status in ('reserved', 'uploading')
      and v_existing.audio_path is not null
      and v_existing.upload_deadline_at > v_now then
      outcome_code := 'RESERVED';
      reserved_job_id := v_existing.id;
      reserved_project_id := v_existing.project_id;
      reserved_audio_path := v_existing.audio_path;
      reserved_expected_audio_bytes := v_existing.expected_audio_bytes;
      reserved_status := v_existing.status;
      reserved_upload_deadline_at := v_existing.upload_deadline_at;
      reserved_expires_at := v_existing.expires_at;
      replayed := true;
    else
      outcome_code := 'IDEMPOTENCY_CONFLICT';
      replayed := false;
    end if;
    return next;
    return;
  end if;

  select c.*
  into strict v_config
  from public.transcription_reservation_config as c
  where c.singleton
  for update;

  select count(*)::integer
  into v_attempts
  from public.transcription_reservation_attempts as a
  where a.owner_id = p_user_id
    and a.attempted_at > v_now - make_interval(secs => v_config.rate_limit_window_seconds);

  if v_attempts >= v_config.rate_limit_count then
    outcome_code := 'RATE_LIMITED';
    replayed := false;
    return next;
    return;
  end if;

  insert into public.transcription_reservation_attempts (owner_id, attempted_at)
  values (p_user_id, v_now);

  perform 1
  from public.projects as p
  where p.id = p_project_id
    and p.owner_id = p_user_id
  for update;

  if not found then
    outcome_code := 'PROJECT_NOT_FOUND';
    replayed := false;
    return next;
    return;
  end if;

  if p_expected_audio_bytes > v_config.audio_byte_ceiling then
    outcome_code := 'AUDIO_TOO_LARGE';
    replayed := false;
    return next;
    return;
  end if;

  select tj.*
  into v_active
  from public.transcription_jobs as tj
  where tj.owner_id = p_user_id
    and tj.status in ('reserved', 'uploading', 'queued', 'processing')
  for update;

  if found then
    if v_active.status in ('reserved', 'uploading')
      and v_active.upload_deadline_at is not null
      and v_active.upload_deadline_at <= v_now then
      update public.transcription_jobs
      set status = 'expired',
          cleanup_pending = true,
          cleanup_attempt_count = 0,
          cleanup_last_error_code = null,
          cleanup_next_attempt_at = v_now,
          cleanup_operator_alert = false,
          cleanup_claim_token = null,
          cleanup_claimed_until = null,
          updated_at = v_now
      where id = v_active.id
        and status in ('reserved', 'uploading');

      update public.user_usage_daily
      set reserved_count = greatest(0, reserved_count - 1),
          reserved_audio_bytes = greatest(
            0,
            reserved_audio_bytes - v_active.expected_audio_bytes
          ),
          updated_at = v_now
      where user_id = v_active.owner_id
        and usage_date = (v_active.created_at at time zone 'utc')::date;
    else
      outcome_code := 'ACTIVE_JOB_EXISTS';
      replayed := false;
      return next;
      return;
    end if;
  end if;

  insert into public.user_usage_daily (user_id, usage_date)
  values (p_user_id, (v_now at time zone 'utc')::date)
  on conflict (user_id, usage_date) do nothing;

  select u.*
  into strict v_usage
  from public.user_usage_daily as u
  where u.user_id = p_user_id
    and u.usage_date = (v_now at time zone 'utc')::date
  for update;

  if v_config.daily_job_limit is not null
    and v_usage.reserved_count + v_usage.completed_count >= v_config.daily_job_limit then
    outcome_code := 'DAILY_QUOTA_EXCEEDED';
    replayed := false;
    return next;
    return;
  end if;

  if v_config.daily_audio_byte_limit is not null
    and v_usage.reserved_audio_bytes
      + v_usage.completed_audio_bytes
      + p_expected_audio_bytes > v_config.daily_audio_byte_limit then
    outcome_code := 'DAILY_QUOTA_EXCEEDED';
    replayed := false;
    return next;
    return;
  end if;

  select c.*
  into strict v_capacity
  from public.transcription_storage_capacity as c
  where c.singleton
  for update;

  if v_capacity.reserved_bytes + v_config.audio_byte_ceiling
    > v_config.storage_budget_bytes then
    outcome_code := 'STORAGE_BUDGET_EXCEEDED';
    replayed := false;
    return next;
    return;
  end if;

  v_job_id := gen_random_uuid();
  v_path := p_user_id::text || '/' || p_project_id::text || '/' || v_job_id::text || '/audio';

  insert into public.transcription_jobs (
    id,
    owner_id,
    project_id,
    audio_path,
    expected_audio_bytes,
    status,
    model,
    idempotency_key,
    upload_deadline_at,
    expires_at,
    storage_reserved_bytes,
    requested_at,
    created_at,
    updated_at
  )
  values (
    v_job_id,
    p_user_id,
    p_project_id,
    v_path,
    p_expected_audio_bytes,
    'reserved',
    p_model,
    p_idempotency_key,
    v_now + make_interval(secs => v_config.active_upload_slot_seconds),
    v_now + make_interval(secs => v_config.orphan_retention_seconds),
    v_config.audio_byte_ceiling,
    v_now,
    v_now,
    v_now
  );

  update public.user_usage_daily
  set reserved_count = reserved_count + 1,
      reserved_audio_bytes = reserved_audio_bytes + p_expected_audio_bytes,
      updated_at = v_now
  where user_id = p_user_id
    and usage_date = (v_now at time zone 'utc')::date;

  update public.transcription_storage_capacity
  set reserved_bytes = reserved_bytes + v_config.audio_byte_ceiling,
      updated_at = v_now
  where singleton;

  outcome_code := 'RESERVED';
  reserved_job_id := v_job_id;
  reserved_project_id := p_project_id;
  reserved_audio_path := v_path;
  reserved_expected_audio_bytes := p_expected_audio_bytes;
  reserved_status := 'reserved';
  reserved_upload_deadline_at := v_now + make_interval(secs => v_config.active_upload_slot_seconds);
  reserved_expires_at := v_now + make_interval(secs => v_config.orphan_retention_seconds);
  replayed := false;
  return next;
end;
$$;

-- Recover expired upload slots through the retryable Storage cleanup path. The
-- processing lease branch intentionally remains unchanged until Step 7 routes
-- every terminal executor outcome through cleanup_pending.
create or replace function public.recover_stale_leases()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recovered_count integer := 0;
  v_now timestamptz := clock_timestamp();
  r record;
begin
  delete from public.transcription_reservation_attempts
  where attempted_at < v_now - interval '1 day';

  for r in
    select id, owner_id, expected_audio_bytes, created_at
    from public.transcription_jobs
    where status = 'processing'
      and lease_expiry < v_now
    for update
  loop
    update public.transcription_jobs
    set status = 'timed_out',
        error_code = 'LEASE_TIMEOUT',
        updated_at = v_now
    where id = r.id;

    update public.user_usage_daily
    set reserved_count = greatest(0, reserved_count - 1),
        reserved_audio_bytes = greatest(0, reserved_audio_bytes - r.expected_audio_bytes),
        updated_at = v_now
    where user_id = r.owner_id
      and usage_date = (r.created_at at time zone 'utc')::date;

    v_recovered_count := v_recovered_count + 1;
  end loop;

  for r in
    select
      tj.id,
      tj.owner_id,
      tj.expected_audio_bytes,
      tj.created_at
    from public.transcription_jobs as tj
    cross join public.transcription_reservation_config as c
    where c.singleton
      and tj.status in ('reserved', 'uploading')
      and coalesce(
        tj.upload_deadline_at,
        tj.created_at + make_interval(secs => c.active_upload_slot_seconds)
      ) <= v_now
    for update of tj
  loop
    update public.transcription_jobs
    set status = 'expired',
        error_code = 'UPLOAD_TIMEOUT',
        cleanup_pending = true,
        cleanup_attempt_count = 0,
        cleanup_last_error_code = null,
        cleanup_next_attempt_at = v_now,
        cleanup_operator_alert = false,
        cleanup_claim_token = null,
        cleanup_claimed_until = null,
        updated_at = v_now
    where id = r.id
      and status in ('reserved', 'uploading');

    update public.user_usage_daily
    set reserved_count = greatest(0, reserved_count - 1),
        reserved_audio_bytes = greatest(0, reserved_audio_bytes - r.expected_audio_bytes),
        updated_at = v_now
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

-- The hourly cleanup keeps the 23-hour object-retention contract. Quota is
-- released at the active-to-expired transition; capacity stays reserved until
-- Storage confirms deletion through mark_storage_cleanup_succeeded().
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
    cross join public.transcription_reservation_config as c
    where c.singleton
      and tj.status in ('reserved', 'uploading', 'queued')
      and coalesce(
        tj.expires_at,
        tj.created_at + make_interval(secs => c.orphan_retention_seconds)
      ) < clock_timestamp()
    order by tj.created_at asc
    limit greatest(1, least(coalesce(p_batch_size, 50), 100))
    for update of tj skip locked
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
    where id = r.id
      and status in ('reserved', 'uploading', 'queued');

    update public.user_usage_daily
    set reserved_count = greatest(0, reserved_count - 1),
        reserved_audio_bytes = greatest(0, reserved_audio_bytes - r.expected_audio_bytes),
        updated_at = clock_timestamp()
    where user_id = r.owner_id
      and usage_date = (r.created_at at time zone 'utc')::date;

    return next;
  end loop;
end;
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
  v_reserved_bytes bigint;
  v_already_released boolean;
begin
  select
    tj.storage_reserved_bytes,
    tj.storage_budget_released_at is not null
  into v_reserved_bytes, v_already_released
  from public.transcription_jobs as tj
  where tj.id = p_job_id
    and tj.cleanup_pending
    and tj.cleanup_claim_token = p_claim_token
  for update;

  if not found then
    return false;
  end if;

  update public.transcription_jobs
  set cleanup_pending = false,
      cleanup_last_error_code = null,
      cleanup_next_attempt_at = null,
      cleanup_operator_alert = false,
      cleanup_claim_token = null,
      cleanup_claimed_until = null,
      audio_path = null,
      storage_budget_released_at = coalesce(storage_budget_released_at, clock_timestamp()),
      updated_at = clock_timestamp()
  where id = p_job_id;

  if not v_already_released then
    update public.transcription_storage_capacity
    set reserved_bytes = greatest(0, reserved_bytes - v_reserved_bytes),
        updated_at = clock_timestamp()
    where singleton;
  end if;

  return true;
end;
$$;

alter function public.reserve_transcription_job(uuid, uuid, bigint, uuid, text) owner to postgres;
alter function public.recover_stale_leases() owner to postgres;
alter function public.cleanup_expired_jobs(integer) owner to postgres;
alter function public.mark_storage_cleanup_succeeded(uuid, uuid) owner to postgres;

revoke all on function public.reserve_transcription_job(uuid, uuid, bigint, uuid, text)
  from public, anon, authenticated;
revoke all on function public.recover_stale_leases()
  from public, anon, authenticated;
revoke all on function public.cleanup_expired_jobs(integer)
  from public, anon, authenticated;
revoke all on function public.mark_storage_cleanup_succeeded(uuid, uuid)
  from public, anon, authenticated;

grant execute on function public.reserve_transcription_job(uuid, uuid, bigint, uuid, text)
  to service_role;
grant execute on function public.recover_stale_leases() to service_role;
grant execute on function public.cleanup_expired_jobs(integer) to service_role;
grant execute on function public.mark_storage_cleanup_succeeded(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
