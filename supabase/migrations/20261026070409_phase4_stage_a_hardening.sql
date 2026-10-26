-- Stage A. No quota changes. Progress phases keep the existing active-job index,
-- reservation/retry locks and lease recovery authoritative.
alter table public.transcription_jobs
  add column if not exists source_bytes bigint,
  add column if not exists source_type text,
  add column if not exists source_duration_seconds double precision,
  add column if not exists execution_phase text,
  add column if not exists provider_attempt integer not null default 0;
alter table public.transcription_jobs drop constraint if exists transcription_source_declaration_check;
alter table public.transcription_jobs add constraint transcription_source_declaration_check check (
  (source_bytes is null and source_type is null and source_duration_seconds is null)
  or (source_bytes is not null and source_type is not null and source_duration_seconds is not null
    and source_bytes between 1 and 150000000 and source_type in ('video/mp4','video/quicktime','video/webm')
    and source_duration_seconds > 0 and source_duration_seconds <= 240.25)
);
alter table public.transcription_jobs drop constraint if exists transcription_execution_progress_check;
alter table public.transcription_jobs add constraint transcription_execution_progress_check
  check (provider_attempt between 0 and 4 and (execution_phase is null or execution_phase in ('waiting','running','retrying')));
alter table public.transcription_jobs drop constraint if exists transcription_jobs_status_check;
alter table public.transcription_jobs add constraint transcription_jobs_status_check
  check (status in ('reserved','uploading','queued','processing','completed','failed','expired','timed_out','cancelled'));

create table if not exists public.transcription_execution_config (
  singleton boolean primary key default true check (singleton),
  concurrency_limit integer not null default 4 check (concurrency_limit between 1 and 64)
);
insert into public.transcription_execution_config(singleton) values(true) on conflict do nothing;
alter table public.transcription_execution_config enable row level security;
revoke all on public.transcription_execution_config from public, anon, authenticated;
grant select on public.transcription_execution_config to service_role;

create table if not exists public.transcription_execution_slots (
  job_id uuid primary key references public.transcription_jobs(id) on delete cascade,
  lease_owner text not null,
  lease_expiry timestamptz not null
);
alter table public.transcription_execution_slots enable row level security;
revoke all on public.transcription_execution_slots from public, anon, authenticated;
grant select on public.transcription_execution_slots to service_role;

create or replace function public.reserve_transcription_media(
  p_user_id uuid, p_project_id uuid, p_expected_audio_bytes bigint,
  p_idempotency_key uuid, p_model text, p_source_bytes bigint,
  p_source_type text, p_duration_seconds double precision
) returns table (
  outcome_code text, reserved_job_id uuid, reserved_project_id uuid,
  reserved_audio_path text, reserved_expected_audio_bytes bigint,
  reserved_status text, reserved_upload_deadline_at timestamptz,
  reserved_expires_at timestamptz, replayed boolean
) language plpgsql security definer set search_path = '' as $$
declare r record; j public.transcription_jobs%rowtype;
begin
  if p_source_type is null or p_source_type not in ('video/mp4','video/quicktime','video/webm') then
    outcome_code := 'VIDEO_TYPE_INVALID'; return next; return;
  end if;
  if p_source_bytes is null or p_source_bytes <= 0 or p_duration_seconds is null
    or p_duration_seconds <= 0 or p_duration_seconds = 'NaN'::double precision then
    outcome_code := 'MEDIA_MISMATCH'; return next; return;
  end if;
  if p_source_bytes > 150000000 then outcome_code := 'VIDEO_TOO_LARGE'; return next; return; end if;
  if p_duration_seconds > 240.25 then outcome_code := 'VIDEO_TOO_LONG'; return next; return; end if;
  select * into r from public.reserve_transcription_job(p_user_id,p_project_id,p_expected_audio_bytes,p_idempotency_key,p_model);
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

create or replace function public.acquire_transcription_slot(p_job_id uuid,p_lease_owner text)
returns text language plpgsql security definer set search_path = '' as $$
declare j public.transcription_jobs%rowtype; cap integer;
begin
  -- Every taker locks this singleton before counting: no double-take of last slot.
  select concurrency_limit into strict cap from public.transcription_execution_config where singleton for update;
  select * into j from public.transcription_jobs where id=p_job_id for update;
  if j.status='cancelled' then return 'cancelled'; end if;
  if not found or j.status <> 'processing' or j.lease_owner is distinct from p_lease_owner
    or j.lease_expiry <= clock_timestamp() then return 'lost'; end if;
  delete from public.transcription_execution_slots where lease_expiry <= clock_timestamp();
  if exists(select 1 from public.transcription_execution_slots where job_id=p_job_id and lease_owner=p_lease_owner) then return 'acquired'; end if;
  if (select count(*) from public.transcription_execution_slots) >= cap then
    update public.transcription_jobs set execution_phase='waiting',updated_at=clock_timestamp() where id=p_job_id;
    return 'waiting';
  end if;
  insert into public.transcription_execution_slots values(p_job_id,p_lease_owner,j.lease_expiry);
  update public.transcription_jobs set execution_phase='running',provider_attempt=1,updated_at=clock_timestamp() where id=p_job_id;
  return 'acquired';
end $$;

create or replace function public.release_transcription_slot(p_job_id uuid,p_lease_owner text)
returns void language sql security definer set search_path = '' as $$
  delete from public.transcription_execution_slots where job_id=p_job_id and lease_owner=p_lease_owner;
$$;
create or replace function public.set_transcription_progress(p_job_id uuid,p_lease_owner text,p_phase text,p_attempt integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_phase not in ('running','retrying') or p_attempt not between 1 and 4 then return false; end if;
  update public.transcription_jobs set execution_phase=p_phase,provider_attempt=p_attempt,updated_at=clock_timestamp()
  where id=p_job_id and status='processing' and lease_owner=p_lease_owner and lease_expiry > clock_timestamp();
  return found;
end $$;

create or replace function public.cancel_transcription_job(p_user_id uuid,p_job_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare j public.transcription_jobs%rowtype; t timestamptz := clock_timestamp();
begin
  -- Same profile -> job lock order as reserve/retry.
  perform 1 from public.profiles where id=p_user_id for update;
  select * into j from public.transcription_jobs where id=p_job_id and owner_id=p_user_id for update;
  if not found then return 'JOB_NOT_FOUND'; end if;
  if j.status not in ('reserved','uploading','queued','processing') then return j.status; end if;
  update public.transcription_jobs set status='cancelled',execution_phase=null,
    error_code=null,result_document=null,result_metadata=null,completed_at=t,
    lease_owner=null,lease_expiry=null,retry_available_until=null,
    usage_reservation_released_at=coalesce(usage_reservation_released_at,t),
    cleanup_pending=audio_path is not null,cleanup_claim_token=null,cleanup_claimed_until=null,
    -- Signed upload capabilities cannot be revoked. Keep capacity until the
    -- upload window closes to cover an upload completing after cancellation.
    cleanup_next_attempt_at=case when j.status in ('reserved','uploading') then greatest(t,j.upload_deadline_at) else t end,
    updated_at=t where id=p_job_id;
  if j.usage_reservation_released_at is null then
    update public.user_usage_daily set reserved_count=greatest(0,reserved_count-1),
      reserved_audio_bytes=greatest(0,reserved_audio_bytes-j.expected_audio_bytes),updated_at=t
    where user_id=p_user_id and usage_date=(j.created_at at time zone 'utc')::date;
  end if;
  return 'cancelled';
end $$;

create or replace function public.release_terminal_transcription_slot()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'processing' then
    delete from public.transcription_execution_slots where job_id=new.id;
    new.execution_phase := null;
  end if;
  if new.status='completed' and new.result_metadata->>'model' is not null then
    new.model := new.result_metadata->>'model';
  end if;
  return new;
end $$;

create or replace function public.reject_transcription_upload(p_user_id uuid,p_job_id uuid,p_error_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare j public.transcription_jobs%rowtype;
begin
  perform 1 from public.profiles where id=p_user_id for update;
  select * into j from public.transcription_jobs where id=p_job_id and owner_id=p_user_id for update;
  if not found or j.status not in ('reserved','uploading','queued') then return; end if;
  perform public.cancel_transcription_job(p_user_id,p_job_id);
  update public.transcription_jobs set status='failed',error_code=case when p_error_code in
    ('AUDIO_TYPE_INVALID','AUDIO_SIZE_INVALID','AUDIO_TOO_LARGE','MEDIA_MISMATCH') then p_error_code else 'AUDIO_INVALID' end
  where id=p_job_id;
end $$;
revoke all on function public.reject_transcription_upload(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.reject_transcription_upload(uuid,uuid,text) to service_role;
drop trigger if exists release_terminal_transcription_slot on public.transcription_jobs;
create trigger release_terminal_transcription_slot before update of status on public.transcription_jobs
for each row execute function public.release_terminal_transcription_slot();

-- Claim returns a real cancelled state; the existing completion/failure RPCs
-- reject terminal rows under FOR UPDATE, so a late result can never overwrite it.
-- Recovery's processing -> timed_out/failed transition invokes the same release
-- trigger. Expired slot rows are also reclaimed by the next acquire operation.
revoke all on function public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision) from public,anon,authenticated;
revoke all on function public.acquire_transcription_slot(uuid,text) from public,anon,authenticated;
revoke all on function public.release_transcription_slot(uuid,text) from public,anon,authenticated;
revoke all on function public.set_transcription_progress(uuid,text,text,integer) from public,anon,authenticated;
revoke all on function public.cancel_transcription_job(uuid,uuid) from public,anon,authenticated;
revoke all on function public.release_terminal_transcription_slot() from public,anon,authenticated;
grant execute on function public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision) to service_role;
grant execute on function public.acquire_transcription_slot(uuid,text) to service_role;
grant execute on function public.release_transcription_slot(uuid,text) to service_role;
grant execute on function public.set_transcription_progress(uuid,text,text,integer) to service_role;
grant execute on function public.cancel_transcription_job(uuid,uuid) to service_role;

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
  if v_job.status = 'cancelled' then outcome_code := 'CANCELLED'; return next; return; end if;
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
  if v_object_size > v_audio_ceiling then outcome_code := 'AUDIO_TOO_LARGE'; return next; return; end if;
  if v_object_size is null or v_object_size <> v_job.expected_audio_bytes then
    outcome_code := 'MEDIA_MISMATCH'; return next; return;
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
    'PROVIDER_FAILED', 'RESULT_INVALID', 'PERSISTENCE_FAILED',
    'VIDEO_TOO_LONG', 'AUDIO_TOO_LARGE', 'MEDIA_MISMATCH', 'SLOT_WAIT_TIMEOUT', 'PROVIDER_BUDGET_EXHAUSTED', 'PROVIDER_BLOCKED'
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

