-- FIX: a project deleted while its transcription was running could never be purged.
-- delete_owned_project marks such a job 'cancelled' with cleanup_pending, but claim_pending_storage_cleanup
-- skipped every cancelled job, so the audio cleanup never ran and purge_deleted_projects reported
-- INVARIANT_BLOCKED every hour. Only the one condition changes; the rest is the live definition.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE OR REPLACE FUNCTION public.claim_pending_storage_cleanup(p_batch_size integer DEFAULT 50, p_claim_seconds integer DEFAULT 300)
 RETURNS TABLE(cleanup_job_id uuid, audio_path_to_delete text, claim_token uuid, cleanup_attempt_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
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
      -- A job cancelled because its project was deleted still has audio to clean up, and the
      -- project cannot be purged until it is done. Other cancelled jobs stay with their own flow.
      and (tj.status <> 'cancelled' or exists (
        select 1 from public.projects dp where dp.id = tj.project_id and dp.deletion_requested_at is not null))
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
$function$;
REVOKE ALL ON FUNCTION public.claim_pending_storage_cleanup(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_pending_storage_cleanup(integer, integer) TO service_role;
COMMIT;
