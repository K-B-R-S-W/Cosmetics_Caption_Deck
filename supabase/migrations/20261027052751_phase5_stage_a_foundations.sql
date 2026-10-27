-- Phase 5A foundations. NOT APPLIED by the implementation agent.
-- No existing function body, Storage object, quota or executor behavior changes.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Lock the reviewed application relations while checking and normalizing ACLs.
LOCK TABLE public.profiles, public.projects, public.caption_presets, public.transcription_jobs, public.user_usage_daily, public.cleanup_run_history, public.transcription_reservation_config, public.transcription_storage_capacity, public.transcription_reservation_attempts, public.transcription_execution_config, public.transcription_execution_slots IN SHARE ROW EXCLUSIVE MODE;

-- Fail closed on policies outside the committed owner-policy model. Compare
-- roles, command, permissiveness and BOTH predicates, not policy names alone.
DO $policies$
DECLARE p record; expected record; q text; w text; matched integer := 0;
BEGIN
  FOR p IN SELECT * FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = ANY (ARRAY['profiles','projects','caption_presets','transcription_jobs','user_usage_daily','cleanup_run_history','transcription_reservation_config','transcription_storage_capacity','transcription_reservation_attempts','transcription_execution_config','transcription_execution_slots'])
  LOOP
    SELECT * INTO expected FROM (VALUES
      ('profiles','Users can view their own profile','SELECT','id'),
      ('profiles','Users can update their own profile','UPDATE','id'),
      ('projects','Users can view their own projects','SELECT','owner_id'),
      ('projects','Users can insert their own projects','INSERT','owner_id'),
      ('projects','Users can update their own projects','UPDATE','owner_id'),
      ('projects','Users can delete their own projects','DELETE','owner_id'),
      ('user_usage_daily','Users can view their own daily usage','SELECT','user_id'),
      ('transcription_jobs','Users can view their own transcription jobs','SELECT','owner_id'),
      ('caption_presets','Users can view their own presets','SELECT','owner_id'),
      ('caption_presets','Users can insert their own presets','INSERT','owner_id'),
      ('caption_presets','Users can update their own presets','UPDATE','owner_id'),
      ('caption_presets','Users can delete their own presets','DELETE','owner_id')
    ) AS e(table_name, policy_name, command, owner_column)
    WHERE e.table_name = p.tablename AND e.policy_name = p.policyname;
    IF NOT FOUND THEN RAISE EXCEPTION 'PHASE5_UNEXPECTED_POLICY'; END IF;
    q := replace(regexp_replace(lower(coalesce(p.qual,'')), '[[:space:]()]', '', 'g'), 'asuid', '');
    w := replace(regexp_replace(lower(coalesce(p.with_check,'')), '[[:space:]()]', '', 'g'), 'asuid', '');
    IF p.roles <> ARRAY['authenticated']::name[] OR p.permissive <> 'PERMISSIVE'
      OR p.cmd <> expected.command
      OR (p.cmd IN ('SELECT','UPDATE','DELETE') AND q <> 'selectauth.uid=' || expected.owner_column)
      OR (p.cmd IN ('INSERT','UPDATE') AND w <> 'selectauth.uid=' || expected.owner_column)
      OR (p.cmd = 'INSERT' AND q <> '') OR (p.cmd IN ('SELECT','DELETE') AND w <> '')
    THEN RAISE EXCEPTION 'PHASE5_POLICY_DEFINITION_DRIFT'; END IF;
    matched := matched + 1;
  END LOOP;
  -- Twelve before first application; eleven after removing direct project DELETE.
  IF matched <> 12 AND matched <> 11 THEN RAISE EXCEPTION 'PHASE5_MISSING_OWNER_POLICY'; END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
    ('profiles','Users can view their own profile'),
    ('profiles','Users can update their own profile'),
    ('projects','Users can view their own projects'),
    ('projects','Users can insert their own projects'),
    ('projects','Users can update their own projects'),
    ('user_usage_daily','Users can view their own daily usage'),
    ('transcription_jobs','Users can view their own transcription jobs'),
    ('caption_presets','Users can view their own presets'),
    ('caption_presets','Users can insert their own presets'),
    ('caption_presets','Users can update their own presets'),
    ('caption_presets','Users can delete their own presets')
  ) e(table_name,policy_name) WHERE NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies catalog_policy WHERE catalog_policy.schemaname='public'
      AND catalog_policy.tablename=e.table_name AND catalog_policy.policyname=e.policy_name))
  THEN RAISE EXCEPTION 'PHASE5_MISSING_OWNER_POLICY'; END IF;
END;
$policies$;

-- Known historical Supabase default table grants on the original six tables
-- are intentionally normalized. Unknown grantees/column grants, browser access
-- to internal tables, or table-wide job SELECT are drift and require review.
DO $acl_preflight$
DECLARE r record; a record; role_name text;
BEGIN
  FOR r IN SELECT c.oid,c.relname,c.relowner,c.relacl FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=ANY(ARRAY['profiles','projects','caption_presets','transcription_jobs','user_usage_daily','cleanup_run_history','transcription_reservation_config','transcription_storage_capacity','transcription_reservation_attempts','transcription_execution_config','transcription_execution_slots'])
  LOOP
    FOR a IN SELECT * FROM pg_catalog.aclexplode(coalesce(r.relacl,pg_catalog.acldefault('r',r.relowner))) LOOP
      role_name := CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END;
      IF a.grantee <> r.relowner AND role_name NOT IN ('PUBLIC','anon','authenticated','service_role')
        AND NOT (r.relname='profiles' AND role_name='supabase_auth_admin' AND a.privilege_type='INSERT')
      THEN RAISE EXCEPTION 'PHASE5_UNEXPECTED_TABLE_GRANTEE'; END IF;
      IF role_name IN ('PUBLIC','anon','authenticated') AND (
        (r.relname IN ('transcription_reservation_config','transcription_storage_capacity','transcription_reservation_attempts','transcription_execution_config','transcription_execution_slots'))
        OR (r.relname='transcription_jobs' AND a.privilege_type='SELECT')
      ) THEN RAISE EXCEPTION 'PHASE5_UNEXPECTED_INTERNAL_TABLE_GRANT'; END IF;
      IF a.grantee<>r.relowner AND a.is_grantable THEN RAISE EXCEPTION 'PHASE5_UNEXPECTED_GRANT_OPTION'; END IF;
    END LOOP;
    FOR a IN SELECT x.*,att.attname FROM pg_catalog.pg_attribute att
      CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) x
      WHERE att.attrelid=r.oid AND att.attnum>0 AND NOT att.attisdropped LOOP
      role_name := CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END;
      IF a.grantee=r.relowner THEN CONTINUE; END IF;
      -- Accept MR safe-job SELECT and our own rerunnable column allowlists.
      IF NOT (
        (role_name='authenticated' AND r.relname='transcription_jobs' AND a.privilege_type='SELECT'
          AND a.attname=ANY(ARRAY['id','owner_id','project_id','expected_audio_bytes','actual_audio_bytes','status','model','attempt_count','error_code','requested_at','uploaded_at','started_at','completed_at','expires_at','created_at','updated_at','upload_deadline_at']))
        OR (role_name='authenticated' AND r.relname='profiles' AND a.privilege_type='UPDATE' AND a.attname='display_name')
        OR (role_name='authenticated' AND r.relname='projects' AND a.privilege_type IN ('INSERT','UPDATE')
          AND a.attname=ANY(ARRAY['owner_id','title','caption_document','source_metadata','version','source_fingerprint','document_schema_version','status'])
          AND (a.privilege_type='INSERT' OR a.attname<>'owner_id'))
        OR (role_name='authenticated' AND r.relname='caption_presets' AND a.privilege_type IN ('INSERT','UPDATE')
          AND a.attname=ANY(ARRAY['owner_id','name','preset_document']) AND (a.privilege_type='INSERT' OR a.attname<>'owner_id'))
      ) OR a.is_grantable THEN RAISE EXCEPTION 'PHASE5_UNEXPECTED_COLUMN_GRANT'; END IF;
    END LOOP;
  END LOOP;
END;
$acl_preflight$;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS source_fingerprint jsonb,
  ADD COLUMN IF NOT EXISTS document_schema_version integer,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft';

-- SQL CHECK accepts NULL; require every planned predicate to be TRUE instead.
-- Legacy caption_document={} with NULL document_schema_version remains valid.
DO $constraints$
DECLARE item record; invalid_count bigint; existing record; expression_hash text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('projects_edit_revision_check', $expr$version > 0$expr$),
    ('projects_document_schema_version_check', $expr$document_schema_version IS NULL OR document_schema_version > 0$expr$),
    ('projects_caption_object_check', $expr$jsonb_typeof(caption_document) = 'object'$expr$),
    ('projects_source_metadata_object_check', $expr$jsonb_typeof(source_metadata) = 'object'$expr$),
    ('projects_source_fingerprint_check', $expr$source_fingerprint IS NULL OR (
    jsonb_typeof(source_fingerprint) = 'object'
    AND source_fingerprint ?& ARRAY['version','size','lastModified','duration','width','height','rotation','videoCodec','audioCodec','sampleSha256']
    AND source_fingerprint->>'version' = 'v1'
    AND jsonb_typeof(source_fingerprint->'version') = 'string'
    AND jsonb_typeof(source_fingerprint->'sampleSha256') = 'string'
    AND source_fingerprint->>'sampleSha256' ~ '^[0-9a-f]{64}$'
    AND jsonb_typeof(source_fingerprint->'videoCodec') = 'string'
    AND length(source_fingerprint->>'videoCodec') > 0
    AND jsonb_typeof(source_fingerprint->'audioCodec') = 'string'
    AND length(source_fingerprint->>'audioCodec') > 0
    AND jsonb_typeof(source_fingerprint->'size') = 'number'
    AND source_fingerprint->>'size' ~ '^[0-9]{1,16}$'
    AND jsonb_typeof(source_fingerprint->'lastModified') = 'number'
    AND source_fingerprint->>'lastModified' ~ '^[0-9]{1,16}$'
    AND jsonb_typeof(source_fingerprint->'duration') = 'number'
    AND CASE WHEN source_fingerprint->>'duration' ~ '^[0-9]{1,16}([.][0-9]{1,16})?$'
      THEN (source_fingerprint->>'duration')::numeric > 0 ELSE false END
    AND jsonb_typeof(source_fingerprint->'width') = 'number'
    AND source_fingerprint->>'width' ~ '^[1-9][0-9]{0,5}$'
    AND jsonb_typeof(source_fingerprint->'height') = 'number'
    AND source_fingerprint->>'height' ~ '^[1-9][0-9]{0,5}$'
    AND jsonb_typeof(source_fingerprint->'rotation') = 'number'
    AND source_fingerprint->>'rotation' IN ('0','90','180','270')
  )$expr$),
    ('projects_document_schema_agreement_check', $expr$document_schema_version IS NULL OR (
    caption_document ? 'version'
    AND jsonb_typeof(caption_document->'version') = 'number'
    AND caption_document->'version' = to_jsonb(document_schema_version)
  )$expr$),
    ('projects_status_check', $expr$status IN ('draft','ready')$expr$),
    ('projects_no_cloud_source_video_check', $expr$NOT (source_metadata ?| ARRAY['source_video_path','sourceVideoPath','cloud_source_video_path','cloudSourceVideoPath','source_video_url','sourceVideoUrl','source_video_bucket','sourceVideoBucket'])$expr$)
  ) AS checks(constraint_name, expression)
  LOOP
    EXECUTE format('SELECT count(*) FROM public.projects WHERE (%s) IS NOT TRUE', item.expression) INTO invalid_count;
    IF invalid_count>0 THEN
      RAISE EXCEPTION 'PHASE5_INCOMPATIBLE_PROJECT_ROWS count=%',invalid_count;
    END IF;
    SELECT c.oid,c.contype,pg_catalog.pg_get_expr(c.conbin,c.conrelid) AS expression,
      pg_catalog.obj_description(c.oid,'pg_constraint') AS marker INTO existing
    FROM pg_catalog.pg_constraint c
    WHERE c.conrelid='public.projects'::regclass AND c.conname=item.constraint_name;
    IF FOUND THEN
      IF existing.contype<>'c' OR existing.marker IS DISTINCT FROM 'phase5-stage-a:' || md5(existing.expression)
      THEN RAISE EXCEPTION 'PHASE5_EXISTING_CONSTRAINT_DRIFT'; END IF;
    ELSE
      EXECUTE format('ALTER TABLE public.projects ADD CONSTRAINT %I CHECK ((%s) IS TRUE) NOT VALID',item.constraint_name,item.expression);
      SELECT md5(pg_catalog.pg_get_expr(c.conbin,c.conrelid)) INTO expression_hash
      FROM pg_catalog.pg_constraint c WHERE c.conrelid='public.projects'::regclass AND c.conname=item.constraint_name;
      EXECUTE format('COMMENT ON CONSTRAINT %I ON public.projects IS %L',item.constraint_name,'phase5-stage-a:' || expression_hash);
    END IF;
    EXECUTE format('ALTER TABLE public.projects VALIDATE CONSTRAINT %I',item.constraint_name);
  END LOOP;
END;
$constraints$;

CREATE INDEX IF NOT EXISTS idx_projects_owner_updated_id ON public.projects(owner_id, updated_at DESC, id);
DO $index_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid=i.indexrelid
    WHERE i.indexrelid='public.idx_projects_owner_updated_id'::regclass
      AND i.indrelid='public.projects'::regclass AND i.indisvalid AND i.indisready
      AND NOT i.indisunique AND i.indpred IS NULL AND i.indexprs IS NULL
      AND i.indnatts=3 AND i.indnkeyatts=3
      AND ARRAY(SELECT a.attname::text FROM unnest(i.indkey::smallint[]) WITH ORDINALITY k(attnum,ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum ORDER BY k.ord)
          = ARRAY['owner_id','updated_at','id']
      AND i.indoption::smallint[] = '[0:2]={0,3,0}'::smallint[]
  ) THEN RAISE EXCEPTION 'PHASE5_PROJECT_INDEX_DRIFT'; END IF;
END;
$index_check$;


-- Explicitly remove table AND column rights, including column grants that
-- survive a table REVOKE. Never change auth-admin or function EXECUTE rights.
DO $normalize$
DECLARE r record; columns text; seq_name text; acl record;
BEGIN
  FOR r IN SELECT c.oid,c.relname FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=ANY(ARRAY['profiles','projects','caption_presets','transcription_jobs','user_usage_daily','cleanup_run_history','transcription_reservation_config','transcription_storage_capacity','transcription_reservation_attempts','transcription_execution_config','transcription_execution_slots'])
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',r.relname);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role',r.relname);
    SELECT string_agg(quote_ident(attname),', ' ORDER BY attnum) INTO columns
      FROM pg_catalog.pg_attribute WHERE attrelid=r.oid AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE SELECT (%s), INSERT (%s), UPDATE (%s), REFERENCES (%s) ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role',columns,columns,columns,columns,r.relname);
  END LOOP;
  seq_name := pg_catalog.pg_get_serial_sequence('public.transcription_reservation_attempts','id');
  IF seq_name IS NULL THEN RAISE EXCEPTION 'PHASE5_MISSING_ATTEMPTS_SEQUENCE'; END IF;
  FOR acl IN SELECT x.*,c.relowner FROM pg_catalog.pg_class c CROSS JOIN LATERAL
    pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('S',c.relowner))) x WHERE c.oid=seq_name::regclass
  LOOP
    IF acl.grantee<>acl.relowner AND acl.grantee<>0 AND pg_catalog.pg_get_userbyid(acl.grantee) NOT IN ('anon','authenticated','service_role')
      THEN RAISE EXCEPTION 'PHASE5_UNEXPECTED_SEQUENCE_GRANTEE'; END IF;
    IF acl.grantee<>acl.relowner AND acl.is_grantable THEN RAISE EXCEPTION 'PHASE5_UNEXPECTED_SEQUENCE_GRANT_OPTION'; END IF;
  END LOOP;
  EXECUTE format('REVOKE ALL PRIVILEGES ON SEQUENCE %s FROM PUBLIC, anon, authenticated, service_role',seq_name::regclass);
  EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO service_role',seq_name::regclass);
END;
$normalize$;

GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE(display_name) ON public.profiles TO authenticated;
GRANT SELECT ON public.projects TO authenticated;
GRANT INSERT(owner_id,title,caption_document,source_metadata,version,source_fingerprint,document_schema_version,status) ON public.projects TO authenticated;
GRANT UPDATE(title,caption_document,source_metadata,version,source_fingerprint,document_schema_version,status) ON public.projects TO authenticated;
GRANT SELECT, DELETE ON public.caption_presets TO authenticated;
GRANT INSERT(owner_id,name,preset_document) ON public.caption_presets TO authenticated;
GRANT UPDATE(name,preset_document) ON public.caption_presets TO authenticated;
GRANT SELECT ON public.user_usage_daily TO authenticated;
GRANT SELECT(id,owner_id,project_id,expected_audio_bytes,actual_audio_bytes,status,model,attempt_count,error_code,requested_at,uploaded_at,started_at,completed_at,expires_at,created_at,updated_at,upload_deadline_at) ON public.transcription_jobs TO authenticated;
DROP POLICY IF EXISTS "Users can delete their own projects" ON public.projects;

-- Minimum direct service-role rights from the complete trusted-consumer audit.
-- profiles/execution config/slots have no direct callers; definer RPCs run as
-- postgres and do not need service-role table privileges. Auth trigger unchanged.
GRANT SELECT, INSERT, DELETE ON public.projects TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.caption_presets, public.transcription_jobs, public.user_usage_daily TO service_role;
GRANT SELECT, INSERT ON public.cleanup_run_history TO service_role;
-- Owner-approved amendment: live fixtures restore config/capacity and seed/prune attempts.
GRANT SELECT, UPDATE ON public.transcription_reservation_config, public.transcription_storage_capacity TO service_role;
GRANT SELECT, INSERT, DELETE ON public.transcription_reservation_attempts TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';
