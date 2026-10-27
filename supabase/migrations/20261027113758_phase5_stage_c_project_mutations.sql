-- Phase 5C Part 2A. Authored offline; NOT APPLIED.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.projects IN SHARE ROW EXCLUSIVE MODE;
-- Match JS exactly: reject controls before trimming the shared horizontal whitespace set.
DO $preflight$
DECLARE invalid_count bigint;
BEGIN
  SELECT pg_catalog.count(*) INTO invalid_count FROM public.projects
  WHERE title IS NULL OR title ~ U&'[\0001-\001F\007F-\009F\2028\2029]'
    OR pg_catalog.char_length(pg_catalog.btrim(title, U&' \00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\202F\205F\3000\FEFF')) NOT BETWEEN 1 AND 120;
  IF invalid_count > 0 THEN RAISE EXCEPTION 'PROJECT_TITLE_INVALID_COUNT:%', invalid_count; END IF;
END;
$preflight$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.projects'::regclass AND conname='projects_title_bounds_check') THEN
    ALTER TABLE public.projects ADD CONSTRAINT projects_title_bounds_check
      CHECK (title !~ U&'[\0001-\001F\007F-\009F\2028\2029]' AND pg_catalog.char_length(pg_catalog.btrim(title, U&' \00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\202F\205F\3000\FEFF')) BETWEEN 1 AND 120) NOT VALID;
    COMMENT ON CONSTRAINT projects_title_bounds_check ON public.projects IS 'phase5-stage-c-title-v1';
  ELSE
    IF (SELECT pg_catalog.obj_description(oid, 'pg_constraint') FROM pg_catalog.pg_constraint WHERE conrelid='public.projects'::regclass AND conname='projects_title_bounds_check') IS DISTINCT FROM 'phase5-stage-c-title-v1' THEN
      RAISE EXCEPTION 'PROJECT_TITLE_CONSTRAINT_DRIFT';
    END IF;
  END IF;
END;
$constraint$;
ALTER TABLE public.projects VALIDATE CONSTRAINT projects_title_bounds_check;
CREATE SCHEMA IF NOT EXISTS project_private AUTHORIZATION postgres;
ALTER SCHEMA project_private OWNER TO postgres;
REVOKE ALL ON SCHEMA project_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA project_private TO authenticated;
-- Fail closed if another private function is callable; never broad-revoke
-- unrelated functions or silently normalize unexpected application contracts.
DO $private_preflight$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='project_private' AND c.relkind IN ('r','p') AND (
      pg_catalog.has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR pg_catalog.has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
    )
  ) THEN RAISE EXCEPTION 'PROJECT_PRIVATE_TABLE_GRANT_DRIFT'; END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='project_private'
      AND p.oid::regprocedure::text NOT IN ('project_private.create_owned_project(text)', 'project_private.rename_owned_project(uuid,integer,text)')
      AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
  ) THEN RAISE EXCEPTION 'PROJECT_PRIVATE_EXECUTE_DRIFT'; END IF;
END;
$private_preflight$;

CREATE OR REPLACE FUNCTION project_private.create_owned_project(p_title text)
RETURNS TABLE(id uuid, title text, updated_at timestamptz, version integer, status text, source_metadata jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $create$
DECLARE owner_uid uuid := auth.uid(); normalized text;
BEGIN
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  IF p_title IS NULL OR p_title ~ U&'[\0001-\001F\007F-\009F\2028\2029]' THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  normalized := pg_catalog.btrim(p_title, U&' \00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\202F\205F\3000\FEFF');
  IF pg_catalog.char_length(normalized) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_uid::text, 5371));
  IF (SELECT pg_catalog.count(*) FROM public.projects AS p WHERE p.owner_id = auth.uid()) >= 100 THEN
    RAISE EXCEPTION 'PROJECT_LIMIT_REACHED';
  END IF;
  RETURN QUERY INSERT INTO public.projects AS p
    (owner_id,title,caption_document,source_metadata,version,source_fingerprint,document_schema_version,status)
    VALUES (auth.uid(),normalized,'{}'::jsonb,'{}'::jsonb,1,NULL,NULL,'draft')
    RETURNING p.id,p.title,p.updated_at,p.version,p.status,p.source_metadata;
END;
$create$;

CREATE OR REPLACE FUNCTION project_private.rename_owned_project(p_project_id uuid,p_expected_revision integer,p_title text)
RETURNS TABLE(id uuid, title text, updated_at timestamptz, version integer, status text, source_metadata jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $rename$
DECLARE owner_uid uuid := auth.uid(); existing record; normalized text;
BEGIN
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  SELECT p.id,p.title,p.version INTO existing FROM public.projects AS p
    WHERE p.id=p_project_id AND p.owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  -- Decide ownership before disclosing revision or input conflicts.
  IF p_expected_revision IS NULL OR p_expected_revision < 1 THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  IF existing.version <> p_expected_revision THEN RAISE EXCEPTION 'PROJECT_REVISION_CONFLICT'; END IF;
  IF p_title IS NULL OR p_title ~ U&'[\0001-\001F\007F-\009F\2028\2029]' THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  normalized := pg_catalog.btrim(p_title, U&' \00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\202F\205F\3000\FEFF');
  IF pg_catalog.char_length(normalized) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  IF existing.title = normalized THEN
    RETURN QUERY SELECT p.id,p.title,p.updated_at,p.version,p.status,p.source_metadata
      FROM public.projects AS p WHERE p.id=p_project_id AND p.owner_id = auth.uid();
    RETURN;
  END IF;
  IF existing.version = 2147483647 THEN RAISE EXCEPTION 'PROJECT_REVISION_CONFLICT'; END IF;
  RETURN QUERY UPDATE public.projects AS p SET title=normalized,version=p.version+1
    WHERE p.id=p_project_id AND p.owner_id = auth.uid()
    RETURNING p.id,p.title,p.updated_at,p.version,p.status,p.source_metadata;
END;
$rename$;

CREATE OR REPLACE FUNCTION public.create_owned_project(p_title text)
RETURNS TABLE(id uuid, title text, updated_at timestamptz, version integer, status text, source_metadata jsonb)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $wrapper$
  SELECT * FROM project_private.create_owned_project(p_title);
$wrapper$;
CREATE OR REPLACE FUNCTION public.rename_owned_project(p_project_id uuid,p_expected_revision integer,p_title text)
RETURNS TABLE(id uuid, title text, updated_at timestamptz, version integer, status text, source_metadata jsonb)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $wrapper$
  SELECT * FROM project_private.rename_owned_project(p_project_id,p_expected_revision,p_title);
$wrapper$;
ALTER FUNCTION project_private.create_owned_project(text) OWNER TO postgres;
ALTER FUNCTION project_private.rename_owned_project(uuid,integer,text) OWNER TO postgres;
ALTER FUNCTION public.create_owned_project(text) OWNER TO postgres;
ALTER FUNCTION public.rename_owned_project(uuid,integer,text) OWNER TO postgres;
-- Owner-approved correction: invoker wrappers require caller EXECUTE on helpers.
REVOKE ALL ON FUNCTION project_private.create_owned_project(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION project_private.rename_owned_project(uuid,integer,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_owned_project(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rename_owned_project(uuid,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION project_private.create_owned_project(text) TO authenticated;
GRANT EXECUTE ON FUNCTION project_private.rename_owned_project(uuid,integer,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_owned_project(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rename_owned_project(uuid,integer,text) TO authenticated;
REVOKE INSERT, UPDATE ON TABLE public.projects FROM authenticated;
REVOKE INSERT (id,owner_id,title,caption_document,source_metadata,version,created_at,updated_at,source_fingerprint,document_schema_version,status), UPDATE (id,owner_id,title,caption_document,source_metadata,version,created_at,updated_at,source_fingerprint,document_schema_version,status) ON public.projects FROM authenticated;
-- Existing owner SELECT/RLS, DELETE denial, and service_role ACLs unchanged.
COMMIT;
NOTIFY pgrst, 'reload schema';
