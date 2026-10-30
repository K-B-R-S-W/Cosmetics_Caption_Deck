-- DRAFT ONLY, NOT APPLIED. Disable OWN_KEY_ENABLED and stop own-key work first.
-- Refuse silent job reclassification or destructive loss of encrypted keys.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.transcription_jobs, public.provider_keys IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.transcription_jobs WHERE key_mode = 'own') THEN
    RAISE EXCEPTION 'OWN_KEY_ROLLBACK_JOBS_REMAIN';
  END IF;
  IF EXISTS (SELECT 1 FROM public.provider_keys) THEN
    RAISE EXCEPTION 'OWN_KEY_ROLLBACK_KEYS_REMAIN';
  END IF;
END;
$$;
-- Restore the exact Phase 5F definition before removing the own-key objects.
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

REVOKE ALL ON FUNCTION public.cleanup_expired_jobs(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_jobs(integer) TO service_role;

DROP FUNCTION public.reserve_own_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision);
DROP FUNCTION public.reserve_own_transcription_job(uuid,uuid,bigint,uuid,text);
DROP FUNCTION public.complete_own_transcription_job(uuid,text,jsonb,jsonb);
ALTER TABLE public.transcription_jobs DROP COLUMN key_mode;
DROP TABLE public.provider_keys;
COMMIT;
NOTIFY pgrst, 'reload schema';
