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
DROP FUNCTION public.reserve_own_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision);
DROP FUNCTION public.reserve_own_transcription_job(uuid,uuid,bigint,uuid,text);
DROP FUNCTION public.complete_own_transcription_job(uuid,text,jsonb,jsonb);
ALTER TABLE public.transcription_jobs DROP COLUMN key_mode;
DROP TABLE public.provider_keys;
COMMIT;
NOTIFY pgrst, 'reload schema';
