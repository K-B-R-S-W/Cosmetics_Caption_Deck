-- Rollback for 20261116100000_phase6_runB_alignment_jobs.sql
-- Restores the pre-Run-B cleanup functions and removes the alignment ledger.
-- NOT APPLIED by the coding agent.

begin;
set local lock_timeout = '5s';

drop function if exists public.enqueue_alignment_job(uuid, jsonb, double precision);
drop function if exists public.claim_alignment_job(text, text, text, integer);
drop function if exists public.get_alignment_job_context(uuid);
drop function if exists public.complete_alignment_job(uuid, text, jsonb, jsonb);
drop function if exists public.fail_alignment_job(uuid, text, text, text);
drop function if exists public.get_alignment_status(uuid, uuid);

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

alter function public.cleanup_expired_jobs(integer) owner to postgres;
alter function public.claim_pending_storage_cleanup(integer, integer) owner to postgres;
revoke all on function public.cleanup_expired_jobs(integer) from public, anon, authenticated;
revoke all on function public.claim_pending_storage_cleanup(integer, integer) from public, anon, authenticated;
grant execute on function public.cleanup_expired_jobs(integer) to service_role;
grant execute on function public.claim_pending_storage_cleanup(integer, integer) to service_role;

drop table if exists public.alignment_jobs;

commit;
notify pgrst, 'reload schema';
