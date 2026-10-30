-- PHASE 6 RUN 3: DRAFT ONLY, NOT APPLIED. Ships disabled in application code.
-- Existing shared reservation/completion RPCs and lifecycle barriers are untouched.
-- Cleanup release accounting is corrected for already-released reservations.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.provider_keys (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider = 'gemini'),
  ciphertext text NOT NULL CHECK (char_length(ciphertext) BETWEEN 28 AND 268),
  iv text NOT NULL CHECK (char_length(iv) = 16),
  auth_tag text NOT NULL CHECK (char_length(auth_tag) = 24),
  key_version integer NOT NULL CHECK (key_version > 0),
  last4 text NOT NULL CHECK (char_length(last4) = 4),
  status text NOT NULL CHECK (status IN ('active', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_validated_at timestamptz,
  PRIMARY KEY (user_id, provider)
);
ALTER TABLE public.provider_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.provider_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.provider_keys TO service_role;
-- Intentionally zero anon/authenticated policies. Service role bypasses RLS.
ALTER TABLE public.transcription_jobs ADD COLUMN key_mode text NOT NULL DEFAULT 'shared'
  CONSTRAINT transcription_jobs_key_mode_check CHECK (key_mode IN ('shared', 'own'));

CREATE FUNCTION public.reserve_own_transcription_job(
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
set search_path = '' SET lock_timeout = '5s' AS $$
declare
  v_now timestamptz := clock_timestamp();
  v_config public.transcription_reservation_config%rowtype;
  v_existing public.transcription_jobs%rowtype;
  v_active public.transcription_jobs%rowtype;
  v_capacity public.transcription_storage_capacity%rowtype;
  v_job_id uuid;
  v_path text;
  v_attempts integer;
BEGIN
  PERFORM project_private.deletion_gate();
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


  perform 1 from public.projects p where p.id=p_project_id and p.owner_id=p_user_id and p.deletion_requested_at is null;
  if not found then outcome_code := 'PROJECT_NOT_FOUND'; replayed := false; return next; return; end if;

  select tj.* into v_existing
  from public.transcription_jobs as tj
  where tj.owner_id = p_user_id and tj.idempotency_key = p_idempotency_key
  for update;

  if found then
    if v_existing.key_mode = 'own'
      and v_existing.project_id = p_project_id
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

  -- Replays retain their recorded payer even if its key was removed or rejected.
  -- Lock the account key after its profile; settings changes use the same owner.
  perform 1 from public.provider_keys k where k.user_id=p_user_id and k.provider='gemini' and k.status='active' for share;
  if not found then outcome_code := 'OWN_KEY_UNAVAILABLE'; replayed := false; return next; return; end if;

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
  where p.id = p_project_id and p.owner_id = p_user_id and p.deletion_requested_at is null for update;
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
  -- Own jobs keep an empty usage row for the deletion/purge existence invariant,
  -- but never reserve/consume the shared daily allowance.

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
    requested_at, created_at, updated_at, key_mode, usage_reservation_released_at
  ) values (
    v_job_id, p_user_id, p_project_id, v_path, p_expected_audio_bytes,
    'reserved', p_model, p_idempotency_key,
    v_now + make_interval(secs => v_config.active_upload_slot_seconds),
    v_now + make_interval(secs => v_config.orphan_retention_seconds),
    v_config.audio_byte_ceiling, v_now, v_now, v_now, 'own', v_now
  );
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

CREATE FUNCTION public.reserve_own_transcription_media(
  p_user_id uuid, p_project_id uuid, p_expected_audio_bytes bigint,
  p_idempotency_key uuid, p_model text, p_source_bytes bigint,
  p_source_type text, p_duration_seconds double precision
) returns table (
  outcome_code text, reserved_job_id uuid, reserved_project_id uuid,
  reserved_audio_path text, reserved_expected_audio_bytes bigint,
  reserved_status text, reserved_upload_deadline_at timestamptz,
  reserved_expires_at timestamptz, replayed boolean
) language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
declare r record; j public.transcription_jobs%rowtype;
BEGIN
  PERFORM project_private.deletion_gate();
  if p_source_type is null or p_source_type not in ('video/mp4','video/quicktime','video/webm') then
    outcome_code := 'VIDEO_TYPE_INVALID'; return next; return;
  end if;
  if p_source_bytes is null or p_source_bytes <= 0 or p_duration_seconds is null
    or p_duration_seconds <= 0 or p_duration_seconds = 'NaN'::double precision then
    outcome_code := 'MEDIA_MISMATCH'; return next; return;
  end if;
  if p_source_bytes > 150000000 then outcome_code := 'VIDEO_TOO_LARGE'; return next; return; end if;
  if p_duration_seconds > 240.25 then outcome_code := 'VIDEO_TOO_LONG'; return next; return; end if;
  select * into r from public.reserve_own_transcription_job(p_user_id,p_project_id,p_expected_audio_bytes,p_idempotency_key,p_model);
  if r.outcome_code = 'RESERVED' then
    select * into j from public.transcription_jobs where id = r.reserved_job_id for update;
    if j.source_bytes is not null and (j.source_bytes <> p_source_bytes or j.source_type <> p_source_type
      or j.source_duration_seconds <> p_duration_seconds) then
      outcome_code := 'IDEMPOTENCY_CONFLICT'; return next; return;
    end if;
    update public.transcription_jobs set source_bytes=p_source_bytes, source_type=p_source_type,
      source_duration_seconds=p_duration_seconds where id=r.reserved_job_id;
  end if;
  outcome_code:=r.outcome_code; reserved_job_id:=r.reserved_job_id; reserved_project_id:=r.reserved_project_id;
  reserved_audio_path:=r.reserved_audio_path; reserved_expected_audio_bytes:=r.reserved_expected_audio_bytes;
  reserved_status:=r.reserved_status; reserved_upload_deadline_at:=r.reserved_upload_deadline_at;
  reserved_expires_at:=r.reserved_expires_at; replayed:=r.replayed; return next;
end $$;

CREATE FUNCTION public.complete_own_transcription_job(
  p_job_id uuid, p_lease_owner text, p_result_document jsonb, p_result_metadata jsonb
)
returns table (
  outcome_code text, cleanup_audio_path text, cleanup_token uuid,
  stored_result jsonb, stored_metadata jsonb
)
language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_token uuid := gen_random_uuid();
BEGIN
  PERFORM project_private.deletion_gate();
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id for update;
  if not found or v_job.key_mode <> 'own' then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  if not exists(select 1 from public.projects p where p.id=v_job.project_id and p.owner_id=v_job.owner_id and p.deletion_requested_at is null) then
    outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  if v_job.status = 'completed' then
    outcome_code := 'ALREADY_COMPLETED'; stored_result := v_job.result_document;
    stored_metadata := v_job.result_metadata; return next; return;
  end if;
  if v_job.status <> 'processing' or v_job.lease_owner is distinct from p_lease_owner
    or v_job.lease_expiry <= v_now then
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
  -- No shared daily reservation/completion counters belong to this own job.
  outcome_code := 'COMPLETED'; cleanup_audio_path := v_job.audio_path;
  cleanup_token := v_token; stored_result := p_result_document;
  stored_metadata := p_result_metadata; return next;
end;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_expired_jobs(p_batch_size integer default 50)
returns table (
  cleaned_job_id uuid,
  audio_path_to_delete text,
  previous_status text
)
language plpgsql
security definer
set search_path = '' SET lock_timeout = '5s' AS $$
-- Deleting jobs are terminal; statement guards prevent reactivation; cleanup remains durable.

declare
  r record;
BEGIN
  PERFORM project_private.deletion_gate();
  for r in
    select
      tj.id,
      tj.audio_path,
      tj.owner_id,
      tj.expected_audio_bytes,
      tj.created_at,
      tj.status,
      tj.usage_reservation_released_at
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

    if r.usage_reservation_released_at is null then
      update public.user_usage_daily
      set reserved_count = greatest(0, reserved_count - 1),
          reserved_audio_bytes = greatest(0, reserved_audio_bytes - r.expected_audio_bytes),
          updated_at = clock_timestamp()
      where user_id = r.owner_id
        and usage_date = (r.created_at at time zone 'utc')::date;

      update public.transcription_jobs
      set usage_reservation_released_at = clock_timestamp()
      where id = r.id and usage_reservation_released_at is null;
    end if;

    return next;
  end loop;
end;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_jobs(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_jobs(integer) TO service_role;

REVOKE ALL ON FUNCTION public.reserve_own_transcription_job(uuid,uuid,bigint,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_own_transcription_job(uuid,uuid,bigint,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.reserve_own_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_own_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision) TO service_role;
REVOKE ALL ON FUNCTION public.complete_own_transcription_job(uuid,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_own_transcription_job(uuid,text,jsonb,jsonb) TO service_role;
COMMIT;
NOTIFY pgrst, 'reload schema';
