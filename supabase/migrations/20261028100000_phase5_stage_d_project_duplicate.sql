-- Phase 5D Part 2C. Authored offline; NOT APPLIED. Existing six function
-- bodies are fingerprinted after newline normalization; no existing RPC is altered.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.projects IN SHARE ROW EXCLUSIVE MODE;
DO $preflight$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (VALUES
 ('project_private.create_owned_project(text)',true,'ee78cf382f43dcff9bd25ec950bfbb5f'),
 ('project_private.rename_owned_project(uuid,integer,text)',true,'19f74caf9c24d7edb0f3d6341b59730a'),
 ('public.create_owned_project(text)',false,'b10f016a60b8688e1e832be8bcb24492'),
 ('public.rename_owned_project(uuid,integer,text)',false,'48700d970e5d816935da175e919dab90'),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',true,'7bf79ff229e3459140eba5ce1fe12205'),
 ('public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',false,'cb42c3a2f5750a334b062e11b13f5bd1')
    ) AS e(signature,definer,source_hash)
    LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature)
    WHERE p.oid IS NULL OR p.prosecdef IS DISTINCT FROM e.definer
      OR p.proowner <> 'postgres'::regrole OR NOT COALESCE(p.proconfig @> ARRAY['search_path=""']::text[],false)
      OR pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n')) IS DISTINCT FROM e.source_hash
      OR NOT pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')
  ) THEN RAISE EXCEPTION 'PROJECT_EXISTING_FUNCTION_DRIFT'; END IF;
  IF NOT pg_catalog.has_schema_privilege('authenticated','project_private','USAGE') THEN RAISE EXCEPTION 'PROJECT_PRIVATE_USAGE_DRIFT'; END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='project_private' AND p.oid::regprocedure::text NOT IN (
      'project_private.create_owned_project(text)', 'project_private.rename_owned_project(uuid,integer,text)',
      'project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)', 'project_private.duplicate_owned_project(uuid)')
      AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
  ) THEN RAISE EXCEPTION 'PROJECT_PRIVATE_EXECUTE_DRIFT'; END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='project_private' AND c.relkind IN ('r','p') AND (
      pg_catalog.has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR pg_catalog.has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
  ) THEN RAISE EXCEPTION 'PROJECT_PRIVATE_TABLE_GRANT_DRIFT'; END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES ('authenticated'),('anon')) r(role_name)
    WHERE pg_catalog.has_table_privilege(r.role_name,'public.projects','INSERT,UPDATE,DELETE')
      OR pg_catalog.has_any_column_privilege(r.role_name,'public.projects','INSERT,UPDATE')
  ) OR NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.projects'::regclass)
  THEN RAISE EXCEPTION 'PROJECT_TABLE_GRANT_DRIFT'; END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    WHERE p.oid IN (pg_catalog.to_regprocedure('public.duplicate_owned_project(uuid)'),pg_catalog.to_regprocedure('project_private.duplicate_owned_project(uuid)'))
      AND (p.proowner <> 'postgres'::regrole OR EXISTS (
        SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
        WHERE a.privilege_type='EXECUTE' AND a.grantee NOT IN (0,'anon'::regrole,'authenticated'::regrole,'postgres'::regrole)))
  ) THEN RAISE EXCEPTION 'PROJECT_DUPLICATE_ACL_DRIFT'; END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION project_private.duplicate_owned_project(p_project_id uuid)
RETURNS TABLE(id uuid, title text, updated_at timestamptz, version integer, status text, source_metadata jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $duplicate$
DECLARE owner_uid uuid := auth.uid(); source_row record; copy_title text;
BEGIN
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_uid::text, 5371));
  SELECT p.title,p.caption_document,p.document_schema_version,p.source_metadata INTO source_row
    FROM public.projects AS p WHERE p.id=p_project_id AND p.owner_id=owner_uid FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  IF (SELECT pg_catalog.count(*) FROM public.projects AS p WHERE p.owner_id=owner_uid) >= 100 THEN
    RAISE EXCEPTION 'PROJECT_LIMIT_REACHED';
  END IF;
  IF NOT COALESCE(
    (source_row.caption_document='{}'::jsonb AND source_row.document_schema_version IS NULL)
    OR (source_row.document_schema_version=17 AND pg_catalog.jsonb_typeof(source_row.caption_document)='object'
      AND source_row.caption_document->'version'='17'::jsonb
      AND pg_catalog.octet_length(source_row.caption_document::text)<=2097152), false)
  THEN RAISE EXCEPTION 'PROJECT_UNSUPPORTED'; END IF;
  IF pg_catalog.char_length(source_row.title)<=113 THEN
    copy_title := source_row.title || ' (copy)';
  ELSE
    copy_title := pg_catalog.rtrim(pg_catalog.left(source_row.title,113), U&' \00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\202F\205F\3000\FEFF') || ' (copy)';
  END IF;
  RETURN QUERY INSERT INTO public.projects AS p
    (owner_id,title,caption_document,document_schema_version,source_metadata,version,status,source_fingerprint)
    VALUES (owner_uid,copy_title,source_row.caption_document,source_row.document_schema_version,source_row.source_metadata,1,'draft',NULL)
    RETURNING p.id,p.title,p.updated_at,p.version,p.status,p.source_metadata;
END;
$duplicate$;
CREATE OR REPLACE FUNCTION public.duplicate_owned_project(p_project_id uuid)
RETURNS TABLE(id uuid, title text, updated_at timestamptz, version integer, status text, source_metadata jsonb)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $wrapper$
  SELECT * FROM project_private.duplicate_owned_project(p_project_id);
$wrapper$;
ALTER FUNCTION project_private.duplicate_owned_project(uuid) OWNER TO postgres;
ALTER FUNCTION public.duplicate_owned_project(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.duplicate_owned_project(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.duplicate_owned_project(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION project_private.duplicate_owned_project(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.duplicate_owned_project(uuid) TO authenticated;
COMMIT;
NOTIFY pgrst, 'reload schema';
