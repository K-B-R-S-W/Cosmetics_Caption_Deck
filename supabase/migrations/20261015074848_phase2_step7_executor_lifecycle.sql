-- Phase 2 Step 7: protected executor lifecycle, retry window, and durable
-- result storage. Storage metadata is read-only here; object deletion remains
-- exclusively in the Storage API.
--
-- Quota/capacity ledger (R = reserved counters, C = completed counters,
-- S = transcription_storage_capacity.reserved_bytes):
--
-- Transition                    R count/bytes    C count/bytes    S
-- claim                         unchanged        unchanged        unchanged
-- complete (attempt 1 or 2)     -1 once          +1 once          unchanged
-- fail attempt 1                -1 once          unchanged        unchanged
-- timeout attempt 1             -1 once          unchanged        unchanged
-- retry claim                   unchanged        unchanged        unchanged
-- retry fail/timeout            unchanged        unchanged        unchanged
-- retry-window expiry           unchanged        unchanged        unchanged
-- supersession by reservation   unchanged for an older failed/timed_out job;
--                               a stale active upload releases R once
-- Storage deletion confirmed    unchanged        unchanged        -reserved once
--
-- usage_reservation_released_at guards the only R decrement,
-- usage_completion_recorded_at guards the only C increment, and
-- storage_budget_released_at guards the only S decrement.
--
-- Worked examples:
-- fail -> retry -> complete: reservation R +1; fail R -1; retry no ledger
-- change; complete C +1; confirmed deletion S -reserved once.
-- fail -> retry -> fail: reservation R +1; first fail R -1; retry and second
-- fail do not change usage; confirmed deletion S -reserved once.
-- timeout -> retry: reservation R +1; timeout R -1; retry does not reserve
-- again; its completion increments C once or its failure leaves C unchanged.

alter table public.transcription_reservation_config
  add column if not exists retry_window_seconds integer not null default 7200;

alter table public.transcription_reservation_config
  drop constraint if exists transcription_reservation_config_retry_window_check;
alter table public.transcription_reservation_config
  add constraint transcription_reservation_config_retry_window_check
  check (retry_window_seconds between 60 and 82800);

alter table public.transcription_jobs
  add column if not exists result_document jsonb,
  add column if not exists result_metadata jsonb,
  add column if not exists retry_available_until timestamptz,
  add column if not exists usage_reservation_released_at timestamptz,
  add column if not exists usage_completion_recorded_at timestamptz;

alter table public.transcription_jobs
  drop constraint if exists transcription_jobs_attempt_count_check;
alter table public.transcription_jobs
  add constraint transcription_jobs_attempt_count_check
  check (attempt_count between 0 and 2);

alter table public.transcription_jobs
  drop constraint if exists transcription_jobs_result_state_check;
alter table public.transcription_jobs
  add constraint transcription_jobs_result_state_check
  check (
    status = 'completed'
    or (result_document is null and result_metadata is null)
  );

create index if not exists idx_transcription_jobs_retryable
  on public.transcription_jobs (owner_id, retry_available_until)
  where status in ('failed', 'timed_out') and attempt_count = 1;

-- Existing development rows predate release markers. Active rows still own a
-- reservation; terminal rows have already passed a release transition.
update public.transcription_jobs
set usage_reservation_released_at = coalesce(
      usage_reservation_released_at,
      case
        when status in ('completed', 'failed', 'expired', 'timed_out')
          then updated_at
      end
    ),
    usage_completion_recorded_at = coalesce(
      usage_completion_recorded_at,
      case when status = 'completed' then completed_at end
    )
where usage_reservation_released_at is null
   or (status = 'completed' and usage_completion_recorded_at is null);

-- A new reservation permanently ends retry eligibility for the same user's
-- older failed/timed_out attempt. Profile locking serializes this with retry.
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
    outcome_code := 'INVALID_REQUEST'; replayed := false; return next; return;
  end if;

  perform 1 from public.profiles as p where p.id = p_user_id for update;
  if not found then
    outcome_code := 'PROJECT_NOT_FOUND'; replayed := false; return next; return;
  end if;

  select tj.* into v_existing
  from public.transcription_jobs as tj
  where tj.owner_id = p_user_id and tj.idempotency_key = p_idempotency_key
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
      outcome_code := 'IDEMPOTENCY_CONFLICT'; replayed := false;
    end if;
    return next; return;
  end if;

  select c.* into strict v_config
  from public.transcription_reservation_config as c
  where c.singleton for update;

  select count(*)::integer into v_attempts
  from public.transcription_reservation_attempts as a
  where a.owner_id = p_user_id
    and a.attempted_at > v_now - make_interval(secs => v_config.rate_limit_window_seconds);
  if v_attempts >= v_config.rate_limit_count then
    outcome_code := 'RATE_LIMITED'; replayed := false; return next; return;
  end if;
  insert into public.transcription_reservation_attempts (owner_id, attempted_at)
  values (p_user_id, v_now);

  perform 1 from public.projects as p
  where p.id = p_project_id and p.owner_id = p_user_id for update;
  if not found then
    outcome_code := 'PROJECT_NOT_FOUND'; replayed := false; return next; return;
  end if;
  if p_expected_audio_bytes > v_config.audio_byte_ceiling then
    outcome_code := 'AUDIO_TOO_LARGE'; replayed := false; return next; return;
  end if;

  select tj.* into v_active
  from public.transcription_jobs as tj
  where tj.owner_id = p_user_id
    and tj.status in ('reserved', 'uploading', 'queued', 'processing')
  for update;

  if found then
    if v_active.status in ('reserved', 'uploading')
      and v_active.upload_deadline_at is not null
      and v_active.upload_deadline_at <= v_now then
      update public.transcription_jobs
      set status = 'expired', error_code = 'UPLOAD_TIMEOUT', cleanup_pending = true,
          cleanup_attempt_count = 0, cleanup_last_error_code = null,
          cleanup_next_attempt_at = v_now, cleanup_operator_alert = false,
          cleanup_claim_token = null, cleanup_claimed_until = null,
          usage_reservation_released_at = coalesce(usage_reservation_released_at, v_now),
          updated_at = v_now
      where id = v_active.id and status in ('reserved', 'uploading');
      if v_active.usage_reservation_released_at is null then
        update public.user_usage_daily
        set reserved_count = greatest(0, reserved_count - 1),
            reserved_audio_bytes = greatest(0, reserved_audio_bytes - v_active.expected_audio_bytes),
            updated_at = v_now
        where user_id = v_active.owner_id
          and usage_date = (v_active.created_at at time zone 'utc')::date;
      end if;
    else
      outcome_code := 'ACTIVE_JOB_EXISTS'; replayed := false; return next; return;
    end if;
  end if;

  update public.transcription_jobs
  set retry_available_until = null,
      cleanup_next_attempt_at = v_now,
      updated_at = v_now
  where owner_id = p_user_id
    and status in ('failed', 'timed_out')
    and attempt_count = 1
    and retry_available_until is not null;

  insert into public.user_usage_daily (user_id, usage_date)
  values (p_user_id, (v_now at time zone 'utc')::date)
  on conflict (user_id, usage_date) do nothing;
  select u.* into strict v_usage from public.user_usage_daily as u
  where u.user_id = p_user_id
    and u.usage_date = (v_now at time zone 'utc')::date for update;

  if v_config.daily_job_limit is not null
    and v_usage.reserved_count + v_usage.completed_count >= v_config.daily_job_limit then
    outcome_code := 'DAILY_QUOTA_EXCEEDED'; replayed := false; return next; return;
  end if;
  if v_config.daily_audio_byte_limit is not null
    and v_usage.reserved_audio_bytes + v_usage.completed_audio_bytes
      + p_expected_audio_bytes > v_config.daily_audio_byte_limit then
    outcome_code := 'DAILY_QUOTA_EXCEEDED'; replayed := false; return next; return;
  end if;

  select c.* into strict v_capacity
  from public.transcription_storage_capacity as c where c.singleton for update;
  if v_capacity.reserved_bytes + v_config.audio_byte_ceiling > v_config.storage_budget_bytes then
    outcome_code := 'STORAGE_BUDGET_EXCEEDED'; replayed := false; return next; return;
  end if;

  v_job_id := gen_random_uuid();
  v_path := p_user_id::text || '/' || p_project_id::text || '/' || v_job_id::text || '/audio';
  insert into public.transcription_jobs (
    id, owner_id, project_id, audio_path, expected_audio_bytes, status, model,
    idempotency_key, upload_deadline_at, expires_at, storage_reserved_bytes,
    requested_at, created_at, updated_at
  ) values (
    v_job_id, p_user_id, p_project_id, v_path, p_expected_audio_bytes,
    'reserved', p_model, p_idempotency_key,
    v_now + make_interval(secs => v_config.active_upload_slot_seconds),
    v_now + make_interval(secs => v_config.orphan_retention_seconds),
    v_config.audio_byte_ceiling, v_now, v_now, v_now
  );
  update public.user_usage_daily
  set reserved_count = reserved_count + 1,
      reserved_audio_bytes = reserved_audio_bytes + p_expected_audio_bytes,
      updated_at = v_now
  where user_id = p_user_id and usage_date = (v_now at time zone 'utc')::date;
  update public.transcription_storage_capacity
  set reserved_bytes = reserved_bytes + v_config.audio_byte_ceiling, updated_at = v_now
  where singleton;

  outcome_code := 'RESERVED'; reserved_job_id := v_job_id;
  reserved_project_id := p_project_id; reserved_audio_path := v_path;
  reserved_expected_audio_bytes := p_expected_audio_bytes; reserved_status := 'reserved';
  reserved_upload_deadline_at := v_now + make_interval(secs => v_config.active_upload_slot_seconds);
  reserved_expires_at := v_now + make_interval(secs => v_config.orphan_retention_seconds);
  replayed := false; return next;
end;
$$;

create or replace function public.claim_transcription_job(
  p_user_id uuid, p_job_id uuid, p_lease_owner text
)
returns table (
  outcome_code text, claimed_audio_path text, claimed_project_id uuid,
  claimed_expected_audio_bytes bigint, claimed_actual_audio_bytes bigint,
  claimed_model text, claimed_attempt_count integer, claimed_lease_expiry timestamptz,
  persisted_result jsonb, persisted_metadata jsonb,
  persisted_cleanup_pending boolean
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_audio_ceiling bigint;
  v_object_size bigint;
  v_object_mime text;
begin
  if p_user_id is null or p_job_id is null or coalesce(btrim(p_lease_owner), '') = '' then
    outcome_code := 'INVALID_REQUEST'; return next; return;
  end if;
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id and tj.owner_id = p_user_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  perform 1 from public.projects as p
  where p.id = v_job.project_id and p.owner_id = p_user_id;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  if v_job.status = 'completed' then
    outcome_code := 'ALREADY_COMPLETED';
    persisted_result := v_job.result_document; persisted_metadata := v_job.result_metadata;
    persisted_cleanup_pending := v_job.cleanup_pending;
    return next; return;
  end if;
  if v_job.status = 'processing' then outcome_code := 'ALREADY_PROCESSING'; return next; return; end if;
  if v_job.status not in ('reserved', 'uploading', 'queued') or v_job.attempt_count <> 0 then
    outcome_code := 'JOB_NOT_READY'; return next; return;
  end if;
  if v_job.audio_path is null or v_job.expires_at <= v_now then
    outcome_code := 'AUDIO_NOT_AVAILABLE'; return next; return;
  end if;
  select c.audio_byte_ceiling into strict v_audio_ceiling
  from public.transcription_reservation_config as c where c.singleton;
  select case when coalesce(so.metadata ->> 'size', '') ~ '^[0-9]+$'
      then (so.metadata ->> 'size')::bigint end,
    lower(coalesce(so.metadata ->> 'mimetype', ''))
  into v_object_size, v_object_mime
  from storage.objects as so
  where so.bucket_id = 'transcription-audio' and so.name = v_job.audio_path;
  if not found then outcome_code := 'AUDIO_NOT_AVAILABLE'; return next; return; end if;
  if v_object_mime <> 'audio/wav' then outcome_code := 'AUDIO_TYPE_INVALID'; return next; return; end if;
  if v_object_size is null or v_object_size <> v_job.expected_audio_bytes
    or v_object_size > v_audio_ceiling then
    outcome_code := 'AUDIO_SIZE_INVALID'; return next; return;
  end if;
  update public.transcription_jobs
  set status = 'processing', actual_audio_bytes = v_object_size,
      attempt_count = 1, lease_owner = p_lease_owner,
      lease_expiry = v_now + make_interval(secs => 300),
      started_at = v_now, uploaded_at = coalesce(uploaded_at, v_now),
      error_code = null, retry_available_until = null, updated_at = v_now
  where id = p_job_id;
  outcome_code := 'CLAIMED'; claimed_audio_path := v_job.audio_path;
  claimed_project_id := v_job.project_id;
  claimed_expected_audio_bytes := v_job.expected_audio_bytes;
  claimed_actual_audio_bytes := v_object_size; claimed_model := v_job.model;
  claimed_attempt_count := 1; claimed_lease_expiry := v_now + make_interval(secs => 300);
  return next;
exception when unique_violation then
  outcome_code := 'JOB_NOT_READY'; return next;
end;
$$;

create or replace function public.retry_transcription_job(
  p_user_id uuid, p_job_id uuid, p_lease_owner text
)
returns table (
  outcome_code text, claimed_audio_path text, claimed_project_id uuid,
  claimed_expected_audio_bytes bigint, claimed_actual_audio_bytes bigint,
  claimed_model text, claimed_attempt_count integer, claimed_lease_expiry timestamptz
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_audio_ceiling bigint;
  v_object_size bigint;
  v_object_mime text;
begin
  if p_user_id is null or p_job_id is null or coalesce(btrim(p_lease_owner), '') = '' then
    outcome_code := 'INVALID_REQUEST'; return next; return;
  end if;
  perform 1 from public.profiles as p where p.id = p_user_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id and tj.owner_id = p_user_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  if v_job.status = 'processing' then outcome_code := 'ALREADY_PROCESSING'; return next; return; end if;
  if v_job.status not in ('failed', 'timed_out') or v_job.attempt_count <> 1
    or v_job.retry_available_until is null or v_job.retry_available_until <= v_now
    or v_job.audio_path is null or not v_job.cleanup_pending
    or (v_job.cleanup_claimed_until is not null and v_job.cleanup_claimed_until > v_now) then
    outcome_code := 'RETRY_NOT_AVAILABLE'; return next; return;
  end if;
  if exists (
    select 1 from public.transcription_jobs as active
    where active.owner_id = p_user_id
      and active.id <> p_job_id
      and active.status in ('reserved', 'uploading', 'queued', 'processing')
  ) then outcome_code := 'RETRY_NOT_AVAILABLE'; return next; return; end if;
  perform 1 from public.projects as p
  where p.id = v_job.project_id and p.owner_id = p_user_id;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  select c.audio_byte_ceiling into strict v_audio_ceiling
  from public.transcription_reservation_config as c where c.singleton;
  select case when coalesce(so.metadata ->> 'size', '') ~ '^[0-9]+$'
      then (so.metadata ->> 'size')::bigint end,
    lower(coalesce(so.metadata ->> 'mimetype', ''))
  into v_object_size, v_object_mime
  from storage.objects as so
  where so.bucket_id = 'transcription-audio' and so.name = v_job.audio_path;
  if not found then outcome_code := 'RETRY_NOT_AVAILABLE'; return next; return; end if;
  if v_object_mime <> 'audio/wav' or v_object_size is null
    or v_object_size <> v_job.expected_audio_bytes or v_object_size > v_audio_ceiling then
    outcome_code := 'RETRY_NOT_AVAILABLE'; return next; return;
  end if;
  update public.transcription_jobs
  set status = 'processing', actual_audio_bytes = v_object_size,
      attempt_count = 2, lease_owner = p_lease_owner,
      lease_expiry = v_now + make_interval(secs => 300),
      started_at = v_now, error_code = null, retry_available_until = null,
      cleanup_pending = false, cleanup_attempt_count = 0,
      cleanup_last_error_code = null, cleanup_next_attempt_at = null,
      cleanup_operator_alert = false, cleanup_claim_token = null,
      cleanup_claimed_until = null, updated_at = v_now
  where id = p_job_id;
  outcome_code := 'CLAIMED'; claimed_audio_path := v_job.audio_path;
  claimed_project_id := v_job.project_id;
  claimed_expected_audio_bytes := v_job.expected_audio_bytes;
  claimed_actual_audio_bytes := v_object_size; claimed_model := v_job.model;
  claimed_attempt_count := 2; claimed_lease_expiry := v_now + make_interval(secs => 300);
  return next;
exception when unique_violation then
  outcome_code := 'RETRY_NOT_AVAILABLE'; return next;
end;
$$;

create or replace function public.complete_transcription_job(
  p_job_id uuid, p_lease_owner text, p_result_document jsonb, p_result_metadata jsonb
)
returns table (
  outcome_code text, cleanup_audio_path text, cleanup_token uuid,
  stored_result jsonb, stored_metadata jsonb
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_token uuid := gen_random_uuid();
begin
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  if v_job.status = 'completed' then
    outcome_code := 'ALREADY_COMPLETED'; stored_result := v_job.result_document;
    stored_metadata := v_job.result_metadata; return next; return;
  end if;
  if v_job.status <> 'processing' or v_job.lease_owner is distinct from p_lease_owner then
    outcome_code := 'LEASE_LOST'; return next; return;
  end if;
  if p_result_document is null or p_result_metadata is null then
    outcome_code := 'RESULT_INVALID'; return next; return;
  end if;
  update public.transcription_jobs
  set status = 'completed', result_document = p_result_document,
      result_metadata = p_result_metadata, completed_at = v_now,
      error_code = null, lease_owner = null, lease_expiry = null,
      retry_available_until = null,
      usage_reservation_released_at = coalesce(usage_reservation_released_at, v_now),
      usage_completion_recorded_at = coalesce(usage_completion_recorded_at, v_now),
      cleanup_pending = true, cleanup_attempt_count = 0,
      cleanup_last_error_code = null, cleanup_next_attempt_at = v_now,
      cleanup_operator_alert = false, cleanup_claim_token = v_token,
      cleanup_claimed_until = v_now + make_interval(secs => 300), updated_at = v_now
  where id = p_job_id;
  if v_job.usage_reservation_released_at is null then
    update public.user_usage_daily
    set reserved_count = greatest(0, reserved_count - 1),
        reserved_audio_bytes = greatest(0, reserved_audio_bytes - v_job.expected_audio_bytes),
        updated_at = v_now
    where user_id = v_job.owner_id
      and usage_date = (v_job.created_at at time zone 'utc')::date;
  end if;
  if v_job.usage_completion_recorded_at is null then
    update public.user_usage_daily
    set completed_count = completed_count + 1,
        completed_audio_bytes = completed_audio_bytes + v_job.expected_audio_bytes,
        updated_at = v_now
    where user_id = v_job.owner_id
      and usage_date = (v_job.created_at at time zone 'utc')::date;
  end if;
  outcome_code := 'COMPLETED'; cleanup_audio_path := v_job.audio_path;
  cleanup_token := v_token; stored_result := p_result_document;
  stored_metadata := p_result_metadata; return next;
end;
$$;

create or replace function public.fail_transcription_job(
  p_job_id uuid, p_lease_owner text, p_error_code text
)
returns table (
  outcome_code text, cleanup_audio_path text, cleanup_token uuid,
  retry_until timestamptz
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_config public.transcription_reservation_config%rowtype;
  v_retry_until timestamptz;
  v_token uuid;
  v_error text;
begin
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  if v_job.status <> 'processing' or v_job.lease_owner is distinct from p_lease_owner then
    outcome_code := 'LEASE_LOST'; return next; return;
  end if;
  select c.* into strict v_config from public.transcription_reservation_config as c
  where c.singleton;
  v_error := case when p_error_code in (
    'AUDIO_DOWNLOAD_FAILED', 'AUDIO_INVALID', 'PROVIDER_TIMEOUT',
    'PROVIDER_FAILED', 'RESULT_INVALID', 'PERSISTENCE_FAILED'
  ) then p_error_code else 'EXECUTION_FAILED' end;
  if v_job.attempt_count = 1 and v_job.audio_path is not null
    and v_job.expires_at > v_now then
    v_retry_until := least(
      v_job.expires_at,
      v_now + make_interval(secs => v_config.retry_window_seconds)
    );
  elsif v_job.audio_path is not null then
    v_token := gen_random_uuid();
  end if;
  update public.transcription_jobs
  set status = 'failed', error_code = v_error,
      lease_owner = null, lease_expiry = null,
      retry_available_until = v_retry_until,
      usage_reservation_released_at = coalesce(usage_reservation_released_at, v_now),
      cleanup_pending = audio_path is not null,
      cleanup_attempt_count = 0, cleanup_last_error_code = null,
      cleanup_next_attempt_at = case when audio_path is null then null
        else coalesce(v_retry_until, v_now) end,
      cleanup_operator_alert = false, cleanup_claim_token = v_token,
      cleanup_claimed_until = case when v_token is null then null
        else v_now + make_interval(secs => 300) end,
      updated_at = v_now
  where id = p_job_id;
  if v_job.usage_reservation_released_at is null then
    update public.user_usage_daily
    set reserved_count = greatest(0, reserved_count - 1),
        reserved_audio_bytes = greatest(0, reserved_audio_bytes - v_job.expected_audio_bytes),
        updated_at = v_now
    where user_id = v_job.owner_id
      and usage_date = (v_job.created_at at time zone 'utc')::date;
  end if;
  outcome_code := 'FAILED'; cleanup_audio_path := case when v_token is null then null else v_job.audio_path end;
  cleanup_token := v_token; retry_until := v_retry_until; return next;
end;
$$;

-- Preserve Step 6 reservation-attempt pruning and the reserved/uploading
-- deadline branch. Only the processing branch changes: it releases usage once
-- and routes timed-out audio through cleanup_pending without releasing capacity.
create or replace function public.recover_stale_leases()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_recovered_count integer := 0;
  v_now timestamptz := clock_timestamp();
  v_config public.transcription_reservation_config%rowtype;
  v_retry_until timestamptz;
  r record;
begin
  delete from public.transcription_reservation_attempts
  where attempted_at < v_now - interval '1 day';
  select c.* into strict v_config from public.transcription_reservation_config as c
  where c.singleton;

  for r in
    select tj.* from public.transcription_jobs as tj
    where tj.status = 'processing' and tj.lease_expiry < v_now for update
  loop
    v_retry_until := null;
    if r.attempt_count = 1 and r.audio_path is not null and r.expires_at > v_now then
      v_retry_until := least(r.expires_at, v_now + make_interval(secs => v_config.retry_window_seconds));
    end if;
    update public.transcription_jobs
    set status = case when r.attempt_count = 1 then 'timed_out' else 'failed' end,
        error_code = case when r.attempt_count = 1 then 'LEASE_TIMEOUT' else 'RETRY_LEASE_TIMEOUT' end,
        lease_owner = null, lease_expiry = null,
        retry_available_until = v_retry_until,
        usage_reservation_released_at = coalesce(usage_reservation_released_at, v_now),
        cleanup_pending = audio_path is not null,
        cleanup_attempt_count = 0, cleanup_last_error_code = null,
        cleanup_next_attempt_at = case when audio_path is null then null else coalesce(v_retry_until, v_now) end,
        cleanup_operator_alert = false, cleanup_claim_token = null,
        cleanup_claimed_until = null, updated_at = v_now
    where id = r.id and status = 'processing';
    if r.usage_reservation_released_at is null then
      update public.user_usage_daily
      set reserved_count = greatest(0, reserved_count - 1),
          reserved_audio_bytes = greatest(0, reserved_audio_bytes - r.expected_audio_bytes),
          updated_at = v_now
      where user_id = r.owner_id
        and usage_date = (r.created_at at time zone 'utc')::date;
    end if;
    v_recovered_count := v_recovered_count + 1;
  end loop;

  for r in
    select tj.* from public.transcription_jobs as tj
    cross join public.transcription_reservation_config as c
    where c.singleton and tj.status in ('reserved', 'uploading')
      and coalesce(tj.upload_deadline_at,
        tj.created_at + make_interval(secs => c.active_upload_slot_seconds)) <= v_now
    for update of tj
  loop
    update public.transcription_jobs
    set status = 'expired', error_code = 'UPLOAD_TIMEOUT', cleanup_pending = true,
        cleanup_attempt_count = 0, cleanup_last_error_code = null,
        cleanup_next_attempt_at = v_now, cleanup_operator_alert = false,
        cleanup_claim_token = null, cleanup_claimed_until = null,
        usage_reservation_released_at = coalesce(usage_reservation_released_at, v_now),
        updated_at = v_now
    where id = r.id and status in ('reserved', 'uploading');
    if r.usage_reservation_released_at is null then
      update public.user_usage_daily
      set reserved_count = greatest(0, reserved_count - 1),
          reserved_audio_bytes = greatest(0, reserved_audio_bytes - r.expected_audio_bytes),
          updated_at = v_now
      where user_id = r.owner_id
        and usage_date = (r.created_at at time zone 'utc')::date;
    end if;
    v_recovered_count := v_recovered_count + 1;
  end loop;

  insert into public.cleanup_run_history (job_type, status, items_processed, error_details, executed_at)
  values ('lease_recovery', 'completed', v_recovered_count, null, clock_timestamp());
  return v_recovered_count;
exception when others then
  insert into public.cleanup_run_history (job_type, status, items_processed, error_details, executed_at)
  values ('lease_recovery', 'failed', 0, jsonb_build_object('error', SQLERRM), clock_timestamp());
  return -1;
end;
$$;

alter function public.reserve_transcription_job(uuid, uuid, bigint, uuid, text) owner to postgres;
alter function public.claim_transcription_job(uuid, uuid, text) owner to postgres;
alter function public.retry_transcription_job(uuid, uuid, text) owner to postgres;
alter function public.complete_transcription_job(uuid, text, jsonb, jsonb) owner to postgres;
alter function public.fail_transcription_job(uuid, text, text) owner to postgres;
alter function public.recover_stale_leases() owner to postgres;

revoke all on function public.reserve_transcription_job(uuid, uuid, bigint, uuid, text) from public, anon, authenticated;
revoke all on function public.claim_transcription_job(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.retry_transcription_job(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.complete_transcription_job(uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fail_transcription_job(uuid, text, text) from public, anon, authenticated;
revoke all on function public.recover_stale_leases() from public, anon, authenticated;

grant execute on function public.reserve_transcription_job(uuid, uuid, bigint, uuid, text) to service_role;
grant execute on function public.claim_transcription_job(uuid, uuid, text) to service_role;
grant execute on function public.retry_transcription_job(uuid, uuid, text) to service_role;
grant execute on function public.complete_transcription_job(uuid, text, jsonb, jsonb) to service_role;
grant execute on function public.fail_transcription_job(uuid, text, text) to service_role;
grant execute on function public.recover_stale_leases() to service_role;

notify pgrst, 'reload schema';
