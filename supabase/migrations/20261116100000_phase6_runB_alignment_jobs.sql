-- Update 2 Run B: on-demand forced-alignment job ledger.
-- NOT APPLIED by the coding agent. The owner applies this migration.
--
-- The browser merges alignment words into the editor document. This migration
-- never writes result_document. It only stores the word snapshot at enqueue time
-- and the validated result until the editor applies it.

begin;
set local lock_timeout = '5s';

create table if not exists public.alignment_jobs (
  id uuid primary key default gen_random_uuid(),
  transcription_job_id uuid not null unique
    references public.transcription_jobs(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued','claimed','completed','failed','cancelled','expired')),
  attempt_count integer not null default 0 check (attempt_count between 0 and 3),
  attempt_token_hash text
    check (attempt_token_hash is null or attempt_token_hash ~ '^[0-9a-f]{64}$'),
  lease_expires_at timestamptz,
  worker_id text,
  model text,
  audio_duration_seconds double precision
    check (audio_duration_seconds is null or audio_duration_seconds > 0),
  word_snapshot jsonb not null default '[]'::jsonb
    check (jsonb_typeof(word_snapshot) = 'array'),
  result_words jsonb,
  metrics jsonb,
  failure_code text,
  requested_at timestamptz not null default clock_timestamp(),
  claimed_at timestamptz,
  completed_at timestamptz,
  deadline_at timestamptz not null,
  start_attempt_count integer not null default 1
    check (start_attempt_count between 0 and 3),
  start_last_attempt_at timestamptz,
  updated_at timestamptz not null default clock_timestamp()
);

create index if not exists alignment_jobs_status_deadline
  on public.alignment_jobs(status, deadline_at);
create index if not exists alignment_jobs_project_id
  on public.alignment_jobs(project_id);
create index if not exists alignment_jobs_owner_id
  on public.alignment_jobs(owner_id);

alter table public.alignment_jobs enable row level security;
revoke all on table public.alignment_jobs from public, anon, authenticated, service_role;

-- Enqueue is idempotent per transcription job. It only accepts a completed job
-- whose project is not deleting. The caller starts the Machine when should_start.
create or replace function public.enqueue_alignment_job(
  p_job_id uuid,
  p_word_snapshot jsonb,
  p_duration double precision
)
returns table (enqueued boolean, should_start boolean)
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_id uuid;
begin
  enqueued := false;
  should_start := false;
  if p_job_id is null
    or p_word_snapshot is null
    or jsonb_typeof(p_word_snapshot) <> 'array'
    or jsonb_array_length(p_word_snapshot) = 0
    or p_duration is null
    or p_duration <= 0 then
    return next;
    return;
  end if;

  select tj.* into v_job
  from public.transcription_jobs as tj
  join public.projects as p on p.id = tj.project_id
  where tj.id = p_job_id
    and tj.status = 'completed'
    and p.owner_id = tj.owner_id
    and p.deletion_requested_at is null
  for update of tj;

  if not found then
    return next;
    return;
  end if;

  insert into public.alignment_jobs (
    transcription_job_id, project_id, owner_id, status,
    audio_duration_seconds, word_snapshot, requested_at, deadline_at,
    start_attempt_count, start_last_attempt_at, updated_at
  ) values (
    v_job.id, v_job.project_id, v_job.owner_id, 'queued',
    p_duration, p_word_snapshot, v_now, v_now + interval '30 minutes',
    1, v_now, v_now
  )
  on conflict (transcription_job_id) do nothing
  returning id into v_id;

  if v_id is not null then
    enqueued := true;
    should_start := true;
  end if;
  return next;
end;
$$;

-- Claim one queued row, or a claimed row whose lease expired. Expired deadlines
-- and deleting/cancelled parents are retired instead of being claimed.
create or replace function public.claim_alignment_job(
  p_worker_id text,
  p_model text,
  p_token_hash text,
  p_lease_seconds integer
)
returns table (
  outcome_code text,
  job_id uuid,
  transcription_job_id uuid,
  project_id uuid,
  owner_id uuid,
  audio_path text,
  audio_duration_seconds double precision,
  word_snapshot jsonb,
  attempt_count integer,
  lease_seconds integer
)
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.alignment_jobs%rowtype;
  v_tj public.transcription_jobs%rowtype;
  v_lease integer := greatest(30, least(coalesce(p_lease_seconds, 900), 1800));
  v_attempt integer;
begin
  if p_worker_id is null or p_worker_id = ''
    or p_token_hash is null
    or p_token_hash !~ '^[0-9a-f]{64}$' then
    outcome_code := 'INVALID';
    return next;
    return;
  end if;

  update public.alignment_jobs as aj
  set status = 'expired', completed_at = v_now, updated_at = v_now
  where aj.status in ('queued','claimed')
    and aj.deadline_at <= v_now;

  update public.transcription_jobs as tj
  set cleanup_pending = true,
      cleanup_attempt_count = 0,
      cleanup_last_error_code = null,
      cleanup_next_attempt_at = v_now,
      cleanup_operator_alert = false,
      cleanup_claim_token = null,
      cleanup_claimed_until = null,
      updated_at = v_now
  where tj.status = 'completed'
    and tj.audio_path is not null
    and tj.cleanup_pending = false
    and exists (
      select 1 from public.alignment_jobs as aj
      where aj.transcription_job_id = tj.id and aj.status = 'expired'
    );

  select aj.* into v_job
  from public.alignment_jobs as aj
  join public.transcription_jobs as tj on tj.id = aj.transcription_job_id
  join public.projects as p on p.id = aj.project_id
  where (aj.status = 'queued'
    or (aj.status = 'claimed' and aj.lease_expires_at <= v_now))
    and aj.deadline_at > v_now
    and p.deletion_requested_at is null
    and tj.status = 'completed'
    and p.owner_id = aj.owner_id
  order by aj.requested_at asc
  limit 1
  for update of aj skip locked;

  if not found then
    outcome_code := 'NO_JOB';
    return next;
    return;
  end if;

  select tj.* into v_tj from public.transcription_jobs as tj where tj.id = v_job.transcription_job_id;
  if v_tj.status <> 'completed' then
    update public.alignment_jobs as aj
    set status = 'cancelled', completed_at = v_now, updated_at = v_now
    where aj.id = v_job.id;
    update public.transcription_jobs as tj
    set cleanup_pending = true,
        cleanup_attempt_count = 0,
        cleanup_last_error_code = null,
        cleanup_next_attempt_at = v_now,
        cleanup_operator_alert = false,
        cleanup_claim_token = null,
        cleanup_claimed_until = null,
        updated_at = v_now
    where tj.id = v_job.transcription_job_id and tj.audio_path is not null;
    outcome_code := 'NO_JOB';
    return next;
    return;
  end if;

  v_attempt := v_job.attempt_count + 1;
  if v_attempt > 3 then
    update public.alignment_jobs as aj
    set status = 'failed', failure_code = 'alignment_failed',
        completed_at = v_now, updated_at = v_now,
        attempt_token_hash = null, lease_expires_at = null
    where aj.id = v_job.id;
    update public.transcription_jobs as tj
    set cleanup_pending = true,
        cleanup_attempt_count = 0,
        cleanup_last_error_code = null,
        cleanup_next_attempt_at = v_now,
        cleanup_operator_alert = false,
        cleanup_claim_token = null,
        cleanup_claimed_until = null,
        updated_at = v_now
    where tj.id = v_job.transcription_job_id and tj.audio_path is not null;
    outcome_code := 'FAILED';
    return next;
    return;
  end if;

  update public.alignment_jobs as aj
  set status = 'claimed',
      attempt_count = v_attempt,
      attempt_token_hash = p_token_hash,
      lease_expires_at = v_now + make_interval(secs => v_lease),
      worker_id = left(p_worker_id, 200),
      model = left(coalesce(p_model, ''), 300),
      claimed_at = coalesce(aj.claimed_at, v_now),
      updated_at = v_now
  where aj.id = v_job.id;

  outcome_code := 'CLAIMED';
  job_id := v_job.id;
  transcription_job_id := v_job.transcription_job_id;
  project_id := v_job.project_id;
  owner_id := v_job.owner_id;
  audio_path := v_tj.audio_path;
  audio_duration_seconds := v_job.audio_duration_seconds;
  word_snapshot := v_job.word_snapshot;
  attempt_count := v_attempt;
  lease_seconds := v_lease;
  return next;
end;
$$;

-- The complete route validates ids and times against this snapshot before it
-- calls complete_alignment_job. Service-role only.
create or replace function public.get_alignment_job_context(p_job_id uuid)
returns table (
  outcome_code text,
  transcription_job_id uuid,
  project_id uuid,
  owner_id uuid,
  audio_duration_seconds double precision,
  word_snapshot jsonb,
  status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.alignment_jobs%rowtype;
begin
  select aj.* into v_job from public.alignment_jobs as aj where aj.id = p_job_id;
  if not found then
    outcome_code := 'NOT_FOUND';
    return next;
    return;
  end if;
  outcome_code := 'FOUND';
  transcription_job_id := v_job.transcription_job_id;
  project_id := v_job.project_id;
  owner_id := v_job.owner_id;
  audio_duration_seconds := v_job.audio_duration_seconds;
  word_snapshot := v_job.word_snapshot;
  status := v_job.status;
  return next;
end;
$$;

-- Complete is idempotent for the same attempt token hash. It marks the WAV for
-- the existing storage cleanup mechanism in the same transaction.
create or replace function public.complete_alignment_job(
  p_job_id uuid,
  p_token_hash text,
  p_result_words jsonb,
  p_metrics jsonb
)
returns text
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.alignment_jobs%rowtype;
begin
  select aj.* into v_job from public.alignment_jobs as aj where aj.id = p_job_id for update;
  if not found then return 'NOT_FOUND'; end if;
  if p_token_hash is null or v_job.attempt_token_hash is distinct from p_token_hash then
    return 'STALE';
  end if;
  if not exists (
    select 1 from public.projects p
    where p.id = v_job.project_id and p.owner_id = v_job.owner_id and p.deletion_requested_at is null
  ) or not exists (
    select 1 from public.transcription_jobs tj
    where tj.id = v_job.transcription_job_id and tj.status = 'completed'
  ) then
    return 'GONE';
  end if;
  if v_job.status = 'completed' then
    return 'COMPLETED';
  end if;
  if v_job.status <> 'claimed'
    or v_job.lease_expires_at is null
    or v_job.lease_expires_at <= v_now then
    return 'STALE';
  end if;
  if p_result_words is null or jsonb_typeof(p_result_words) <> 'array' then
    return 'INVALID';
  end if;

  update public.alignment_jobs as aj
  set status = 'completed',
      result_words = p_result_words,
      metrics = p_metrics,
      completed_at = v_now,
      updated_at = v_now,
      lease_expires_at = null
  where aj.id = p_job_id;

  update public.transcription_jobs as tj
  set cleanup_pending = true,
      cleanup_attempt_count = 0,
      cleanup_last_error_code = null,
      cleanup_next_attempt_at = v_now,
      cleanup_operator_alert = false,
      cleanup_claim_token = null,
      cleanup_claimed_until = null,
      updated_at = v_now
  where tj.id = v_job.transcription_job_id
    and tj.status = 'completed'
    and tj.audio_path is not null;

  return 'COMPLETED';
end;
$$;

-- Retryable failures requeue while attempts remain. Everything terminal marks
-- the WAV for cleanup. A retry keeps the same word snapshot.
create or replace function public.fail_alignment_job(
  p_job_id uuid,
  p_token_hash text,
  p_code text,
  p_message text
)
returns text
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.alignment_jobs%rowtype;
  v_retryable boolean := p_code in ('audio_download_failed','timeout','internal');
  v_known boolean := p_code in (
    'audio_download_failed','audio_invalid','too_long','alignment_failed',
    'validation_failed','timeout','oom','internal'
  );
begin
  select aj.* into v_job from public.alignment_jobs as aj where aj.id = p_job_id for update;
  if not found then return 'NOT_FOUND'; end if;
  if p_token_hash is null or v_job.attempt_token_hash is distinct from p_token_hash then
    return 'STALE';
  end if;
  if not exists (
    select 1 from public.projects p
    where p.id = v_job.project_id and p.owner_id = v_job.owner_id and p.deletion_requested_at is null
  ) or not exists (
    select 1 from public.transcription_jobs tj
    where tj.id = v_job.transcription_job_id and tj.status = 'completed'
  ) then
    return 'GONE';
  end if;
  if v_job.status <> 'claimed' then
    return 'STALE';
  end if;

  if v_retryable and v_known and v_job.attempt_count < 3 and v_job.deadline_at > v_now then
    update public.alignment_jobs as aj
    set status = 'queued',
        attempt_token_hash = null,
        lease_expires_at = null,
        worker_id = null,
        failure_code = null,
        updated_at = v_now
    where aj.id = p_job_id;
    return 'RETRY';
  end if;

  update public.alignment_jobs as aj
  set status = 'failed',
      failure_code = case when v_known then p_code else 'internal' end,
      failure_message = left(coalesce(p_message, ''), 500),
      completed_at = v_now,
      updated_at = v_now,
      attempt_token_hash = null,
      lease_expires_at = null
  where aj.id = p_job_id;

  update public.transcription_jobs as tj
  set cleanup_pending = true,
      cleanup_attempt_count = 0,
      cleanup_last_error_code = null,
      cleanup_next_attempt_at = v_now,
      cleanup_operator_alert = false,
      cleanup_claim_token = null,
      cleanup_claimed_until = null,
      updated_at = v_now
  where tj.id = v_job.transcription_job_id
    and tj.status = 'completed'
    and tj.audio_path is not null;

  return 'FAILED';
end;
$$;

-- Owner-scoped status. Service-role only: p_user_id is caller-supplied, so an
-- authenticated client must never be able to pass an arbitrary user id. The
-- status route verifies the user first and passes that id server-side.
create or replace function public.get_alignment_status(
  p_job_id uuid,
  p_user_id uuid
)
returns table (
  state text,
  words jsonb,
  restart_due boolean
)
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.alignment_jobs%rowtype;
  v_project public.projects%rowtype;
  v_tj public.transcription_jobs%rowtype;
  v_restart boolean := false;
begin
  select aj.* into v_job
  from public.alignment_jobs as aj
  join public.projects p on p.id = aj.project_id
  where aj.transcription_job_id = p_job_id
    and p.owner_id = p_user_id
  for update of aj;

  if not found then
    state := 'none';
    restart_due := false;
    return next;
    return;
  end if;

  select p.* into v_project from public.projects p where p.id = v_job.project_id;
  select tj.* into v_tj from public.transcription_jobs tj where tj.id = v_job.transcription_job_id;

  if v_project.deletion_requested_at is not null or v_tj.status = 'cancelled' then
    update public.alignment_jobs aj
    set status = 'cancelled', completed_at = v_now, updated_at = v_now
    where aj.id = v_job.id and aj.status in ('queued','claimed');
    state := 'cancelled';
    restart_due := false;
    return next;
    return;
  end if;

  if v_job.status in ('queued','claimed') and v_job.deadline_at <= v_now then
    update public.alignment_jobs aj
    set status = 'expired', completed_at = v_now, updated_at = v_now
    where aj.id = v_job.id;
    update public.transcription_jobs tj
    set cleanup_pending = true,
        cleanup_attempt_count = 0,
        cleanup_last_error_code = null,
        cleanup_next_attempt_at = v_now,
        cleanup_operator_alert = false,
        cleanup_claim_token = null,
        cleanup_claimed_until = null,
        updated_at = v_now
    where tj.id = v_job.transcription_job_id
      and tj.status = 'completed'
      and tj.audio_path is not null;
    state := 'expired';
    restart_due := false;
    return next;
    return;
  end if;

  if (v_job.status = 'queued'
    or (v_job.status = 'claimed' and v_job.lease_expires_at <= v_now))
    and v_job.attempt_count < 3 then
    if v_job.start_attempt_count < 3
      and (v_job.start_last_attempt_at is null
        or v_job.start_last_attempt_at <= v_now - interval '60 seconds') then
      update public.alignment_jobs aj
      set start_attempt_count = aj.start_attempt_count + 1,
          start_last_attempt_at = v_now,
          updated_at = v_now
      where aj.id = v_job.id;
      v_restart := true;
    end if;
  end if;

  state := case v_job.status
    when 'queued' then 'queued'
    when 'claimed' then 'aligning'
    when 'completed' then 'completed'
    when 'failed' then 'failed'
    when 'expired' then 'expired'
    else 'cancelled'
  end;
  if v_job.status = 'completed' then
    words := coalesce(v_job.result_words, '[]'::jsonb);
  else
    words := null;
  end if;
  restart_due := v_restart;
  return next;
end;
$$;

-- Replace the hourly cleanup functions with alignment-aware guards. The
-- definitions below are the current ones plus the guard and expiry update.
CREATE OR REPLACE FUNCTION public.cleanup_expired_jobs(p_batch_size integer default 50)
returns table (
  cleaned_job_id uuid,
  audio_path_to_delete text,
  previous_status text
)
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s' AS $$
declare
  r record;
BEGIN
  PERFORM project_private.deletion_gate();

  update public.alignment_jobs as aj
  set status = 'expired', completed_at = clock_timestamp(), updated_at = clock_timestamp()
  where aj.status in ('queued','claimed')
    and aj.deadline_at <= clock_timestamp();

  update public.transcription_jobs as tj
  set cleanup_pending = true,
      cleanup_attempt_count = 0,
      cleanup_last_error_code = null,
      cleanup_next_attempt_at = clock_timestamp(),
      cleanup_operator_alert = false,
      cleanup_claim_token = null,
      cleanup_claimed_until = null,
      updated_at = clock_timestamp()
  where tj.status = 'completed'
    and tj.audio_path is not null
    and tj.cleanup_pending = false
    and exists (
      select 1 from public.alignment_jobs aj
      where aj.transcription_job_id = tj.id and aj.status = 'expired'
    );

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
      and not exists (
        select 1 from public.alignment_jobs aj
        where aj.transcription_job_id = tj.id
          and aj.status in ('queued','claimed')
          and clock_timestamp() < aj.deadline_at
          and not exists (
            select 1 from public.projects dp
            where dp.id = tj.project_id and dp.deletion_requested_at is not null
          )
      )
      and tj.status <> 'cancelled'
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

CREATE OR REPLACE FUNCTION public.claim_pending_storage_cleanup(
  p_batch_size integer default 50,
  p_claim_seconds integer default 300
)
returns table (
  cleanup_job_id uuid,
  audio_path_to_delete text,
  claim_token uuid,
  cleanup_attempt_count integer
)
LANGUAGE plpgsql
security definer
set search_path = ''
set lock_timeout = '5s' AS $$
BEGIN
  PERFORM project_private.deletion_gate();
  RETURN QUERY with candidates as materialized (
    select tj.id
    from public.transcription_jobs as tj
    where tj.cleanup_pending
      and not exists (select 1 from public.projects p where p.id=tj.project_id and p.deletion_requested_at is not null and p.purge_after>pg_catalog.clock_timestamp())
      and tj.audio_path is not null
      and tj.cleanup_next_attempt_at <= clock_timestamp()
      and (
        tj.cleanup_claimed_until is null
        or tj.cleanup_claimed_until <= clock_timestamp()
      )
      and not exists (
        select 1 from public.alignment_jobs aj
        where aj.transcription_job_id = tj.id
          and aj.status in ('queued','claimed')
          and clock_timestamp() < aj.deadline_at
          and not exists (
            select 1 from public.projects dp
            where dp.id = tj.project_id and dp.deletion_requested_at is not null
          )
      )
      and tj.status <> 'cancelled'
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
END;
$$;

alter function public.enqueue_alignment_job(uuid, jsonb, double precision) owner to postgres;
alter function public.claim_alignment_job(text, text, text, integer) owner to postgres;
alter function public.get_alignment_job_context(uuid) owner to postgres;
alter function public.complete_alignment_job(uuid, text, jsonb, jsonb) owner to postgres;
alter function public.fail_alignment_job(uuid, text, text, text) owner to postgres;
alter function public.get_alignment_status(uuid, uuid) owner to postgres;
alter function public.cleanup_expired_jobs(integer) owner to postgres;
alter function public.claim_pending_storage_cleanup(integer, integer) owner to postgres;

revoke all on function public.enqueue_alignment_job(uuid, jsonb, double precision) from public, anon, authenticated;
revoke all on function public.claim_alignment_job(text, text, text, integer) from public, anon, authenticated;
revoke all on function public.get_alignment_job_context(uuid) from public, anon, authenticated;
revoke all on function public.complete_alignment_job(uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fail_alignment_job(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.get_alignment_status(uuid, uuid) from public, anon, authenticated;
revoke all on function public.cleanup_expired_jobs(integer) from public, anon, authenticated;
revoke all on function public.claim_pending_storage_cleanup(integer, integer) from public, anon, authenticated;

grant execute on function public.enqueue_alignment_job(uuid, jsonb, double precision) to service_role;
grant execute on function public.claim_alignment_job(text, text, text, integer) to service_role;
grant execute on function public.get_alignment_job_context(uuid) to service_role;
grant execute on function public.complete_alignment_job(uuid, text, jsonb, jsonb) to service_role;
grant execute on function public.fail_alignment_job(uuid, text, text, text) to service_role;
grant execute on function public.get_alignment_status(uuid, uuid) to service_role;
grant execute on function public.cleanup_expired_jobs(integer) to service_role;
grant execute on function public.claim_pending_storage_cleanup(integer, integer) to service_role;

commit;
notify pgrst, 'reload schema';
