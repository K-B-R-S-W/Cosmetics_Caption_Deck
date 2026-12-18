-- Plan 2, phase 5: stored source videos and the 14 day inactivity timer.
-- Additive only: one new table and three service-role functions. No existing table,
-- function, grant or policy changes. Rollback: supabase/rollback/plan2_phase5_project_storage_rollback.sql
BEGIN;
SET LOCAL lock_timeout = '5s';

-- One row per project that has been opened or has a stored video. No foreign key on purpose:
-- a row must outlive its project until the stored video is removed from the bucket, or the
-- object would be orphaned. The daily cleanup removes the object, then the row.
CREATE TABLE IF NOT EXISTS public.project_storage (
  project_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  last_opened_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  media_key text,
  media_size bigint,
  media_type text,
  media_name text,
  media_modified bigint,
  media_uploaded_at timestamptz,
  thumb_key text,
  CONSTRAINT project_storage_media_complete CHECK (
    (media_key IS NULL AND media_size IS NULL AND media_type IS NULL AND media_name IS NULL AND media_modified IS NULL AND media_uploaded_at IS NULL)
    OR (media_key IS NOT NULL AND media_size > 0 AND media_type IS NOT NULL AND media_name IS NOT NULL AND media_modified >= 0 AND media_uploaded_at IS NOT NULL)),
  CONSTRAINT project_storage_media_type CHECK (media_type IS NULL OR media_type IN ('video/mp4','video/quicktime','video/webm'))
);
CREATE INDEX IF NOT EXISTS project_storage_owner ON public.project_storage(owner_id);
CREATE INDEX IF NOT EXISTS project_storage_last_opened ON public.project_storage(last_opened_at);
ALTER TABLE public.project_storage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.project_storage FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.project_storage TO service_role;

-- Existing projects start their 14 days now (launch day).
INSERT INTO public.project_storage (project_id, owner_id)
  SELECT p.id, p.owner_id FROM public.projects AS p
  WHERE p.deletion_requested_at IS NULL
  ON CONFLICT (project_id) DO NOTHING;

-- Projects not opened since p_before, oldest first, with whether a transcription is still running.
CREATE OR REPLACE FUNCTION public.list_inactive_projects(p_before timestamptz, p_limit integer DEFAULT 200)
RETURNS TABLE(project_id uuid, owner_id uuid, last_opened_at timestamptz, has_active_job boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = '' STABLE AS $list$
  SELECT p.id, p.owner_id, COALESCE(s.last_opened_at, p.created_at) AS last_opened_at,
    EXISTS (SELECT 1 FROM public.transcription_jobs j WHERE j.project_id = p.id
      AND j.status IN ('reserved','uploading','queued','processing','waiting','retrying')) AS has_active_job
  FROM public.projects AS p
  LEFT JOIN public.project_storage AS s ON s.project_id = p.id
  WHERE p.deletion_requested_at IS NULL
    AND COALESCE(s.last_opened_at, p.created_at) < p_before
  ORDER BY 3 ASC
  LIMIT LEAST(GREATEST(p_limit, 1), 500);
$list$;

-- Starts the normal project deletion on behalf of the owner, by running the existing guarded
-- function with that owner as the caller. Skips projects with a running job or that were opened
-- after p_cutoff, so a project opened while the job ran is never deleted.
CREATE OR REPLACE FUNCTION public.expire_inactive_project(p_project_id uuid, p_cutoff timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $expire$
DECLARE proj record; opened timestamptz;
BEGIN
  SELECT p.id, p.owner_id, p.version, p.created_at INTO proj FROM public.projects AS p
    WHERE p.id = p_project_id AND p.deletion_requested_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  SELECT s.last_opened_at INTO opened FROM public.project_storage AS s WHERE s.project_id = p_project_id FOR UPDATE;
  IF COALESCE(opened, proj.created_at) >= p_cutoff THEN RETURN 'recently_opened'; END IF;
  IF EXISTS (SELECT 1 FROM public.transcription_jobs j WHERE j.project_id = p_project_id
    AND j.status IN ('reserved','uploading','queued','processing','waiting','retrying')) THEN RETURN 'active_job'; END IF;
  PERFORM pg_catalog.set_config('request.jwt.claim.sub', proj.owner_id::text, true);
  PERFORM pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', proj.owner_id, 'role', 'authenticated')::text, true);
  PERFORM project_private.delete_owned_project(p_project_id, proj.version);
  PERFORM pg_catalog.set_config('request.jwt.claim.sub', '', true);
  PERFORM pg_catalog.set_config('request.jwt.claims', '', true);
  RETURN 'deleting';
END;
$expire$;

-- Timer rows whose project is gone or being deleted: their stored video must be removed from the bucket.
CREATE OR REPLACE FUNCTION public.list_orphan_project_storage(p_limit integer DEFAULT 200)
RETURNS TABLE(project_id uuid, owner_id uuid, media_key text, thumb_key text)
LANGUAGE sql SECURITY DEFINER SET search_path = '' STABLE AS $orphans$
  SELECT s.project_id, s.owner_id, s.media_key, s.thumb_key
  FROM public.project_storage AS s
  WHERE NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = s.project_id AND p.deletion_requested_at IS NULL)
  LIMIT LEAST(GREATEST(p_limit, 1), 500);
$orphans$;

REVOKE ALL ON FUNCTION public.list_inactive_projects(timestamptz, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_inactive_projects(timestamptz, integer) TO service_role;
REVOKE ALL ON FUNCTION public.expire_inactive_project(uuid, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.expire_inactive_project(uuid, timestamptz) TO service_role;

REVOKE ALL ON FUNCTION public.list_orphan_project_storage(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_orphan_project_storage(integer) TO service_role;

COMMIT;
