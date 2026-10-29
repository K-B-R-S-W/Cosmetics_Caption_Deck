-- Stage 5F F1. NOT APPLIED. No SQL runtime proof; Delete UI stays disabled.
-- No retention pruning, Storage writes, sender, schedule, route or worker changes.
BEGIN;
SET LOCAL lock_timeout = '5s';
-- All deployed signatures are checked before any replacement. Unknown bodies fail closed.
LOCK TABLE public.profiles,public.projects,public.transcription_jobs,public.transcription_execution_slots,
  public.user_usage_daily,public.transcription_storage_capacity,public.transcription_reservation_config,
  public.transcription_execution_config,public.transcription_reservation_attempts IN SHARE ROW EXCLUSIVE MODE;
DO $preflight$
DECLARE e record; p record; role_oid oid; q text;
BEGIN
  FOR e IN SELECT * FROM (VALUES
 ('project_private.deletion_gate()',false,true,false,false,ARRAY['3dc07d242b14c89e483819ef0ff9b5c1']::text[]),
 ('project_private.deletion_statement_gate()',false,true,false,false,ARRAY['c0a89d2960d74d6008ac7b3b36da6abe']::text[]),
 ('project_private.deletion_capability_margin_seconds()',false,false,false,false,ARRAY['930bd2ae77dced9df6e1bde1c46a216c']::text[]),
 ('project_private.delete_owned_project(uuid,integer)',false,true,true,false,ARRAY['a57720057cd9c04d4bfee7453a4c957a']::text[]),
 ('public.delete_owned_project(uuid,integer)',false,false,true,false,ARRAY['5e5025241c0f1eb1a0c459fcb6ffc098']::text[]),
 ('project_private.project_deletion_status(uuid)',false,true,true,false,ARRAY['5e5f9a933a263b2f415787fe9aa56fe9']::text[]),
 ('public.project_deletion_status(uuid)',false,false,true,false,ARRAY['6061065cb3716945f97d5068be7c75fc']::text[]),
 ('project_private.purge_deleted_projects(uuid[],timestamp with time zone,integer)',false,true,false,false,ARRAY['d475a8751deaa48069a71a4725bf2a6f']::text[]),
 ('public.purge_deleted_projects(uuid[],timestamp with time zone,integer)',false,true,false,true,ARRAY['186c95cfa6991587100ddc6103b6b4d8']::text[]),
 ('project_private.project_deletion_ops()',false,true,false,false,ARRAY['28a5eef3e56af61488586c682a282d4a']::text[]),
 ('public.project_deletion_ops()',false,true,false,true,ARRAY['a901732f03b7c88ec297037a79fd053e']::text[]),
 ('project_private.create_owned_project(text)',true,true,true,false,ARRAY['ee78cf382f43dcff9bd25ec950bfbb5f','6905b42f462e5be108cf2c91d999dab9']::text[]),
 ('project_private.rename_owned_project(uuid,integer,text)',true,true,true,false,ARRAY['19f74caf9c24d7edb0f3d6341b59730a','151a95ac62e322e34d05f5505a7dffb0']::text[]),
 ('project_private.duplicate_owned_project(uuid)',true,true,true,false,ARRAY['cf13ca3c31a485c19540aa21787ee711','a03ca240df75b09fcc40ef5b879e40c3']::text[]),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',true,true,true,false,ARRAY['8e0a4d67f00b0dfba698703a3d3dfa45','6769abc3053a8576e284f91915da73c9']::text[]),
 ('project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)',true,true,true,false,ARRAY['7d514ae7f264f35efce32ef4010c4f4c','cc25d52b8b83f3ad2f1c63193d96eb5d']::text[]),
 ('public.reserve_transcription_job(uuid,uuid,bigint,uuid,text)',true,true,false,true,ARRAY['d33efcc49494156e30d0a98ccfa8ce9a','26628a45702399bb850fd28e3e090ce0']::text[]),
 ('public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)',true,true,false,true,ARRAY['94a6508fbaac556d1a96297dd56a3771','ef5ab49e43316e8869b7782753ef4147']::text[]),
 ('public.claim_transcription_job(uuid,uuid,text)',true,true,false,true,ARRAY['c2e9af624864c7b1023beb28a769a7a2','8b21b0c3223dadd12066cdf7eec7b885']::text[]),
 ('public.retry_transcription_job(uuid,uuid,text)',true,true,false,true,ARRAY['7a44efd5491e94cf9ea839475c511d96','9b35b02fc16d81a13a3e96c26d20e818']::text[]),
 ('public.complete_transcription_job(uuid,text,jsonb,jsonb)',true,true,false,true,ARRAY['2fc22ca5aed760649a9f85909e482b0d','c555da0e4ece1b4d1a377478602d9ec6']::text[]),
 ('public.fail_transcription_job(uuid,text,text)',true,true,false,true,ARRAY['c5cd232415a8708c9558a8d3f94a2673','cd136fa34a58853a9ff4e628632cbce9']::text[]),
 ('public.acquire_transcription_slot(uuid,text)',true,true,false,true,ARRAY['06881ddd1e4c20a2bc82a5ee294caa44','1a7b1867b597ede019db4224c6a7a406']::text[]),
 ('public.release_transcription_slot(uuid,text)',true,true,false,true,ARRAY['676a1b55bd93826005e83ff214a9df71','45aebe8301b5a93bab38d52fcbb97926']::text[]),
 ('public.set_transcription_progress(uuid,text,text,integer)',true,true,false,true,ARRAY['b630ec9af10d26acd29b5d78ec7ab499','d64d56aa171bffcd243fa492ec1929fb']::text[]),
 ('public.cancel_transcription_job(uuid,uuid)',true,true,false,true,ARRAY['bcc325b5c665cc3cfe329c221e732e2c','fa01a5139969125dfed7290679adb245']::text[]),
 ('public.reject_transcription_upload(uuid,uuid,text)',true,true,false,true,ARRAY['643f445e5e95c74e627b67179c174820','3c3328bbf9561dd2784f0e0bd76af1e6']::text[]),
 ('public.cleanup_expired_jobs(integer)',true,true,false,true,ARRAY['58910f18fe441610d7f6691bcec979d3','c86b2028f4b684e8c32ee5c3a450decb']::text[]),
 ('public.claim_pending_storage_cleanup(integer,integer)',true,true,false,true,ARRAY['63c28b1321235c5267634136823b40f0','51105eea020cf8b7538587b63cb4cb0c']::text[]),
 ('public.mark_storage_cleanup_succeeded(uuid,uuid)',true,true,false,true,ARRAY['9e70c69cb97835c3f3ac182f74a29f2f','c7846fb7c7141c21202d5001044e439b']::text[]),
 ('public.mark_storage_cleanup_failed(uuid,uuid,text)',true,true,false,true,ARRAY['6d67bde9a5072b586fb6313a5eaf19ff','3a9fd6abfbdcf8c88995242aae762a9c']::text[]),
 ('public.recover_stale_leases()',true,true,false,true,ARRAY['a244a31e382d10d45a3ff9b5530130ca','c20218c07a4db42c6acae2cae30ef30f']::text[]),
 ('project_private.guard_project_deletion()',false,true,false,false,ARRAY['ce2fa8ad7ccd00a2289b1d4a7760ff00']::text[]),
 ('project_private.guard_job_deletion()',false,true,false,false,ARRAY['7c449239c1801ddfbc4cdd7a18db77c0']::text[]),
 ('project_private.guard_account_deletion()',false,true,false,false,ARRAY['e9d9cc970d735b08e7ee2960b23c8b16']::text[]),
 ('public.create_owned_project(text)',true,false,true,false,ARRAY['b10f016a60b8688e1e832be8bcb24492']::text[]),
 ('public.rename_owned_project(uuid,integer,text)',true,false,true,false,ARRAY['48700d970e5d816935da175e919dab90']::text[]),
 ('public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',true,false,true,false,ARRAY['cb42c3a2f5750a334b062e11b13f5bd1']::text[]),
 ('public.duplicate_owned_project(uuid)',true,false,true,false,ARRAY['d6dd2a156c8aee9b3bd23496418fac1d']::text[]),
 ('public.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)',true,false,true,false,ARRAY['e193e1df3db877dcd4d37bc989c7b270']::text[])
  ) expected(signature,required,definer,authenticated_execute,service_execute,source_hashes)
  LOOP
    SELECT f.* INTO p FROM pg_catalog.pg_proc f WHERE f.oid=pg_catalog.to_regprocedure(e.signature);
    IF NOT FOUND THEN
      IF e.required THEN RAISE EXCEPTION 'PROJECT_F1_FUNCTION_MISSING_DRIFT:%',e.signature; END IF;
      CONTINUE;
    END IF;
    IF p.proowner<>'postgres'::regrole OR p.prosecdef IS DISTINCT FROM e.definer
      OR NOT coalesce(p.proconfig @> ARRAY['search_path=""']::text[],false)
      OR pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n'))<>ALL(e.source_hashes)
      OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') IS DISTINCT FROM e.authenticated_execute
      OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      OR (p.pronamespace='project_private'::regnamespace AND pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
      OR (e.service_execute AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
      OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
        WHERE a.privilege_type='EXECUTE' AND (
          (a.grantee<>'postgres'::regrole AND NOT(a.grantee='authenticated'::regrole AND e.authenticated_execute)
           AND NOT(a.grantee='service_role'::regrole AND p.pronamespace='public'::regnamespace))
          OR (a.grantee<>'postgres'::regrole AND a.is_grantable)))
    THEN RAISE EXCEPTION 'PROJECT_F1_FUNCTION_DRIFT:%',e.signature; END IF;
  END LOOP;
  IF coalesce(pg_catalog.current_setting('pgrst.db_schemas',true),'') ~ '(^|[,[:space:]])project_private([,[:space:]]|$)' OR EXISTS(SELECT 1 FROM pg_catalog.pg_db_role_setting x CROSS JOIN LATERAL pg_catalog.unnest(x.setconfig) v WHERE v LIKE 'pgrst.db_schemas=%' AND v ~ '(^|[,=[:space:]])project_private([,[:space:]]|$)') THEN RAISE EXCEPTION 'PROJECT_F1_EXPOSED_SCHEMA_DRIFT'; END IF;
  IF NOT pg_catalog.has_schema_privilege('authenticated','project_private','USAGE') THEN RAISE EXCEPTION 'PROJECT_F1_SCHEMA_DRIFT'; END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_proc f JOIN pg_catalog.pg_namespace n ON n.oid=f.pronamespace
    WHERE n.nspname='project_private' AND pg_catalog.has_function_privilege('authenticated',f.oid,'EXECUTE')
    AND f.oid NOT IN (SELECT pg_catalog.to_regprocedure(v.signature) FROM (VALUES
      ('project_private.delete_owned_project(uuid,integer)'),
      ('project_private.project_deletion_status(uuid)'),
      ('project_private.create_owned_project(text)'),
      ('project_private.rename_owned_project(uuid,integer,text)'),
      ('project_private.duplicate_owned_project(uuid)'),
      ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)'),
      ('project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)')
    ) v(signature))) THEN RAISE EXCEPTION 'PROJECT_F1_PRIVATE_EXECUTE_DRIFT'; END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN (VALUES('anon'),('authenticated'),('service_role')) r(role_name)
    WHERE n.nspname='project_private' AND c.relkind IN ('r','p') AND (
      pg_catalog.has_table_privilege(r.role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR pg_catalog.has_any_column_privilege(r.role_name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a WHERE a.grantee=0)
      OR EXISTS(SELECT 1 FROM pg_catalog.pg_attribute att CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a WHERE att.attrelid=c.oid AND a.grantee=0)))
  THEN RAISE EXCEPTION 'PROJECT_F1_PRIVATE_TABLE_GRANT_DRIFT'; END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a WHERE n.nspname='project_private' AND c.relkind IN ('r','p') AND a.grantee<>c.relowner)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_attribute att ON att.attrelid=c.oid CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a WHERE n.nspname='project_private' AND a.grantee<>c.relowner)
  THEN RAISE EXCEPTION 'PROJECT_F1_PRIVATE_TABLE_GRANTEE_DRIFT'; END IF;
  IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated')) r(role_name) CROSS JOIN (VALUES('public.projects'),('public.transcription_jobs')) target(table_name)
    WHERE pg_catalog.has_table_privilege(r.role_name,target.table_name,'INSERT,UPDATE,DELETE')
      OR pg_catalog.has_any_column_privilege(r.role_name,target.table_name,'INSERT,UPDATE'))
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
      WHERE c.oid IN ('public.projects'::regclass,'public.transcription_jobs'::regclass) AND a.grantee=0 AND a.privilege_type IN ('INSERT','UPDATE','DELETE'))
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_attribute att CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
      WHERE att.attrelid IN ('public.projects'::regclass,'public.transcription_jobs'::regclass) AND a.grantee=0 AND a.privilege_type IN ('INSERT','UPDATE'))
  THEN RAISE EXCEPTION 'PROJECT_F1_DIRECT_WRITE_DRIFT'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.projects'::regclass) OR NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.transcription_jobs'::regclass) THEN RAISE EXCEPTION 'PROJECT_F1_RLS_DRIFT'; END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid='public.projects'::regclass
    AND a.attname IN ('deletion_requested_at','deleted_at','purge_after') AND (a.atttypid<>'timestamptz'::regtype OR a.attnotnull OR a.attisdropped))
  THEN RAISE EXCEPTION 'PROJECT_F1_COLUMN_DRIFT'; END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_policy WHERE polrelid='public.projects'::regclass)<>3
    OR (SELECT count(*) FROM pg_catalog.pg_policy WHERE polrelid='public.transcription_jobs'::regclass)<>1
  THEN RAISE EXCEPTION 'PROJECT_F1_POLICY_SET_DRIFT'; END IF;
  FOR p IN SELECT * FROM pg_catalog.pg_policy WHERE polrelid IN ('public.projects'::regclass,'public.transcription_jobs'::regclass) LOOP
    IF p.polroles<>ARRAY['authenticated'::regrole::oid] OR NOT p.polpermissive
      OR NOT ((p.polrelid='public.projects'::regclass AND p.polname IN ('Users can view their own projects','Users can insert their own projects','Users can update their own projects'))
        OR (p.polrelid='public.transcription_jobs'::regclass AND p.polname='Users can view their own transcription jobs'))
    THEN RAISE EXCEPTION 'PROJECT_F1_POLICY_DRIFT'; END IF;
    IF (p.polname LIKE 'Users can view%' AND p.polcmd<>'r') OR (p.polname LIKE 'Users can insert%' AND p.polcmd<>'a') OR (p.polname LIKE 'Users can update%' AND p.polcmd<>'w')
    THEN RAISE EXCEPTION 'PROJECT_F1_POLICY_COMMAND_DRIFT'; END IF;
    IF p.polcmd='r' THEN
      q:=pg_catalog.replace(pg_catalog.regexp_replace(pg_catalog.lower(coalesce(pg_catalog.pg_get_expr(p.polqual,p.polrelid),'')),'[[:space:]()]','','g'),'asuid','');
      IF q<>'selectauth.uid=owner_id' AND pg_catalog.obj_description(p.oid,'pg_policy') IS DISTINCT FROM
        'phase5-f1:'||pg_catalog.md5(pg_catalog.pg_get_expr(p.polqual,p.polrelid))
      THEN RAISE EXCEPTION 'PROJECT_F1_READ_POLICY_DRIFT'; END IF;
    ELSE
      q:=pg_catalog.replace(pg_catalog.regexp_replace(pg_catalog.lower(coalesce(pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid),'')),'[[:space:]()]','','g'),'asuid','');
      IF q<>'selectauth.uid=owner_id' THEN RAISE EXCEPTION 'PROJECT_F1_WRITE_POLICY_DRIFT'; END IF;
    END IF;
  END LOOP;
  IF pg_catalog.to_regclass('project_private.project_deletions') IS NOT NULL AND
    pg_catalog.obj_description(pg_catalog.to_regclass('project_private.project_deletions'),'pg_class') IS DISTINCT FROM 'phase5-f1-deletions-v1:'||(SELECT pg_catalog.md5(pg_catalog.jsonb_build_object(
      'columns',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(a.attname,a.atttypid,a.attnotnull,pg_catalog.pg_get_expr(df.adbin,df.adrelid)) ORDER BY a.attnum) FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef df ON df.adrelid=a.attrelid AND df.adnum=a.attnum WHERE a.attrelid=pg_catalog.to_regclass('project_private.project_deletions') AND a.attnum>0 AND NOT a.attisdropped),
      'constraints',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(c.conname,c.convalidated,pg_catalog.pg_get_constraintdef(c.oid)) ORDER BY c.conname) FROM pg_catalog.pg_constraint c WHERE c.conrelid=pg_catalog.to_regclass('project_private.project_deletions'))
    )::text))
  THEN RAISE EXCEPTION 'PROJECT_F1_TABLE_DRIFT'; END IF;
END;
$preflight$;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS deletion_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS purge_after timestamptz;

CREATE TABLE IF NOT EXISTS project_private.project_deletions (
  owner_id uuid NOT NULL,
  project_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('deleting','deleted','purged')),
  request_revision integer NOT NULL CHECK (request_revision BETWEEN 1 AND 2147483646),
  requested_at timestamptz NOT NULL,
  purge_after timestamptz NOT NULL,
  reconciled_at timestamptz,
  deleted_at timestamptz,
  purged_at timestamptz,
  job_count integer NOT NULL CHECK (job_count BETWEEN 0 AND 1000000),
  failure_count integer NOT NULL DEFAULT 0 CHECK (failure_count BETWEEN 0 AND 2147483647),
  failure_code text CHECK (failure_code IN ('INVARIANT_BLOCKED','BARRIER_PENDING')),
  PRIMARY KEY (owner_id,project_id),
  UNIQUE(project_id),
  CHECK (purge_after >= requested_at),
  CHECK ((
    (state='deleting' AND deleted_at IS NULL AND purged_at IS NULL AND reconciled_at IS NULL)
    OR (state='deleted' AND reconciled_at >= purge_after AND deleted_at >= reconciled_at AND purged_at IS NULL)
    OR (state='purged' AND reconciled_at >= purge_after AND deleted_at >= reconciled_at AND purged_at >= deleted_at)
  ) IS TRUE)
);
-- No FK: account/project cascades must not erase pending work or receipts.
ALTER TABLE project_private.project_deletions OWNER TO postgres;
ALTER TABLE project_private.project_deletions ENABLE ROW LEVEL SECURITY;
DO $table_marker$
BEGIN
  EXECUTE pg_catalog.format('COMMENT ON TABLE project_private.project_deletions IS %L','phase5-f1-deletions-v1:'||(SELECT pg_catalog.md5(pg_catalog.jsonb_build_object(
      'columns',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(a.attname,a.atttypid,a.attnotnull,pg_catalog.pg_get_expr(df.adbin,df.adrelid)) ORDER BY a.attnum) FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef df ON df.adrelid=a.attrelid AND df.adnum=a.attnum WHERE a.attrelid=pg_catalog.to_regclass('project_private.project_deletions') AND a.attnum>0 AND NOT a.attisdropped),
      'constraints',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(c.conname,c.convalidated,pg_catalog.pg_get_constraintdef(c.oid)) ORDER BY c.conname) FROM pg_catalog.pg_constraint c WHERE c.conrelid=pg_catalog.to_regclass('project_private.project_deletions'))
    )::text)));
END;
$table_marker$;
REVOKE ALL ON TABLE project_private.project_deletions FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX IF NOT EXISTS project_deletions_due ON project_private.project_deletions(purge_after,project_id) WHERE state='deleting';
CREATE INDEX IF NOT EXISTS projects_deletion_due ON public.projects(purge_after,id) WHERE deletion_requested_at IS NOT NULL;
DO $constraints$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.projects'::regclass AND conname='projects_deletion_lifecycle_check') THEN
    ALTER TABLE public.projects ADD CONSTRAINT projects_deletion_lifecycle_check CHECK ((
      (deletion_requested_at IS NULL AND deleted_at IS NULL AND purge_after IS NULL)
      OR (deletion_requested_at IS NOT NULL AND purge_after >= deletion_requested_at
        AND (deleted_at IS NULL OR deleted_at >= purge_after)
        AND caption_document='{}'::jsonb AND document_schema_version IS NULL
        AND source_metadata='{}'::jsonb AND source_fingerprint IS NULL AND title='Deleted project')
    ) IS TRUE) NOT VALID;
  ELSE
    IF (SELECT pg_catalog.obj_description(c.oid,'pg_constraint') FROM pg_catalog.pg_constraint c WHERE c.conrelid='public.projects'::regclass AND c.conname='projects_deletion_lifecycle_check') IS DISTINCT FROM
      (SELECT 'phase5-f1:'||pg_catalog.md5(pg_catalog.pg_get_constraintdef(c.oid)) FROM pg_catalog.pg_constraint c WHERE c.conrelid='public.projects'::regclass AND c.conname='projects_deletion_lifecycle_check')
    THEN RAISE EXCEPTION 'PROJECT_F1_LIFECYCLE_CONSTRAINT_DRIFT'; END IF;
  END IF;
END;
$constraints$;
ALTER TABLE public.projects VALIDATE CONSTRAINT projects_deletion_lifecycle_check;
DO $constraint_marker$
DECLARE c record;
BEGIN
  SELECT oid,pg_catalog.pg_get_constraintdef(oid) AS definition INTO c FROM pg_catalog.pg_constraint
    WHERE conrelid='public.projects'::regclass AND conname='projects_deletion_lifecycle_check';
  IF pg_catalog.obj_description(c.oid,'pg_constraint') IS NOT NULL AND pg_catalog.obj_description(c.oid,'pg_constraint') IS DISTINCT FROM 'phase5-f1:'||pg_catalog.md5(c.definition)
  THEN RAISE EXCEPTION 'PROJECT_F1_LIFECYCLE_CONSTRAINT_DRIFT'; END IF;
  EXECUTE pg_catalog.format('COMMENT ON CONSTRAINT projects_deletion_lifecycle_check ON public.projects IS %L','phase5-f1:'||pg_catalog.md5(c.definition));
END;
$constraint_marker$;

-- Conservative F1 transaction serialization: gate -> existing owner advisory/profile
-- -> config/project/job/usage/capacity/slots. The gate precedes all row-lock paths.
-- No provider or Storage I/O is performed while this transaction gate is held.
CREATE OR REPLACE FUNCTION project_private.deletion_gate()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $gate$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(53715,1);
END;
$gate$;
CREATE OR REPLACE FUNCTION project_private.deletion_statement_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $statement_gate$
BEGIN
  PERFORM project_private.deletion_gate();
  RETURN NULL;
END;
$statement_gate$;

CREATE OR REPLACE FUNCTION project_private.deletion_capability_margin_seconds()
RETURNS integer LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $margin$
  SELECT 300; -- Five minutes, proposed and UNPROVEN; change this single constant later.
$margin$;

CREATE OR REPLACE FUNCTION project_private.delete_owned_project(p_project_id uuid,p_expected_revision integer)
RETURNS TABLE(state text,revision integer,purge_after timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $request_delete$
DECLARE
  owner_uid uuid := auth.uid(); p public.projects%rowtype; j public.transcription_jobs%rowtype;
  receipt project_private.project_deletions%rowtype; t timestamptz; barrier timestamptz;
  -- Easily changed conservative constant; five minutes is NOT a proven Storage bound.
  capability_margin_seconds CONSTANT integer := project_private.deletion_capability_margin_seconds();
  upload_window integer; jobs integer;
BEGIN
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  PERFORM project_private.deletion_gate();
  t := pg_catalog.clock_timestamp();
  SELECT d.* INTO receipt FROM project_private.project_deletions d
    WHERE d.owner_id=auth.uid() AND d.project_id=p_project_id FOR UPDATE;
  IF FOUND THEN
    -- A receipt proves this caller's own prior request; missing IDs never do.
    RETURN QUERY SELECT receipt.state,receipt.request_revision+1,receipt.purge_after;
    RETURN;
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_uid::text,5371));
  PERFORM 1 FROM public.profiles x WHERE x.id=auth.uid() FOR UPDATE;
  SELECT x.* INTO p FROM public.projects x
    WHERE x.id=p_project_id AND x.owner_id=auth.uid() AND x.deletion_requested_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  IF p_expected_revision IS NULL OR p_expected_revision<1 THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  IF p.version<>p_expected_revision THEN RAISE EXCEPTION 'PROJECT_REVISION_CONFLICT'; END IF;
  IF p.version=2147483647 THEN RAISE EXCEPTION 'PROJECT_REVISION_OVERFLOW'; END IF;
  SELECT c.active_upload_slot_seconds INTO STRICT upload_window FROM public.transcription_reservation_config c WHERE c.singleton;
  -- Covers all job states and a token mint already in flight, not just uploading.
  -- A sufficiently delayed external mint can outlive this assumption: F2/runtime gate.
  SELECT CASE WHEN count(*)=0 THEN t ELSE greatest(t+pg_catalog.make_interval(secs=>upload_window),max(x.upload_deadline_at))
    +pg_catalog.make_interval(secs=>capability_margin_seconds) END,count(*)::integer INTO barrier,jobs
    FROM public.transcription_jobs x WHERE x.project_id=p_project_id AND x.owner_id=auth.uid();
  IF jobs>1000000 THEN RAISE EXCEPTION 'PROJECT_DELETE_JOB_LIMIT'; END IF;
  INSERT INTO project_private.project_deletions(owner_id,project_id,state,request_revision,requested_at,purge_after,job_count)
    VALUES(auth.uid(),p_project_id,'deleting',p.version,t,barrier,jobs);
  -- Lock jobs deterministically before modifying any ledger.
  FOR j IN SELECT x.* FROM public.transcription_jobs x
    WHERE x.project_id=p_project_id AND x.owner_id=auth.uid() ORDER BY x.id FOR UPDATE
  LOOP
    IF j.owner_id IS DISTINCT FROM owner_uid THEN RAISE EXCEPTION 'PROJECT_DELETE_OWNER_DRIFT'; END IF;
    IF j.usage_reservation_released_at IS NULL THEN
      UPDATE public.user_usage_daily u SET reserved_count=u.reserved_count-1,
        reserved_audio_bytes=u.reserved_audio_bytes-j.expected_audio_bytes,updated_at=t
        WHERE u.user_id=auth.uid() AND u.usage_date=(j.created_at AT TIME ZONE 'utc')::date
          AND u.reserved_count>=1 AND u.reserved_audio_bytes>=j.expected_audio_bytes;
      IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_DELETE_USAGE_DRIFT'; END IF;
    END IF;
    IF j.status='completed' AND j.usage_completion_recorded_at IS NULL THEN
      RAISE EXCEPTION 'PROJECT_DELETE_COMPLETION_DRIFT';
    END IF;
    UPDATE public.transcription_jobs x SET
      status=CASE WHEN x.status IN ('reserved','uploading','queued','processing') THEN 'cancelled' ELSE x.status END,
      result_document=NULL,result_metadata=NULL,retry_available_until=NULL,
      lease_owner=NULL,lease_expiry=NULL,execution_phase=NULL,
      completed_at=coalesce(x.completed_at,t),usage_reservation_released_at=coalesce(x.usage_reservation_released_at,t),
      audio_path=coalesce(x.audio_path,owner_uid::text||'/'||p_project_id::text||'/'||x.id::text||'/audio'),
      cleanup_pending=true,
      -- Keep a live cleanup token/lease valid. Do not lose a pending object path.
      cleanup_next_attempt_at=greatest(barrier,coalesce(x.cleanup_next_attempt_at,t)),
      updated_at=t
      WHERE x.id=j.id AND x.owner_id=auth.uid() AND x.project_id=p_project_id;
    DELETE FROM public.transcription_execution_slots s WHERE s.job_id=j.id
      AND EXISTS(SELECT 1 FROM public.transcription_jobs x WHERE x.id=s.job_id AND x.owner_id=auth.uid() AND x.project_id=p_project_id);
  END LOOP;
  -- Owner mismatch is an existing-data anomaly, not work to silently leave behind.
  IF EXISTS(SELECT 1 FROM public.transcription_jobs x WHERE x.project_id=p_project_id AND x.owner_id<>auth.uid()) THEN
    RAISE EXCEPTION 'PROJECT_DELETE_OWNER_DRIFT';
  END IF;
  UPDATE public.projects x SET caption_document='{}'::jsonb,document_schema_version=NULL,
    source_metadata='{}'::jsonb,source_fingerprint=NULL,title='Deleted project',version=x.version+1,
    deletion_requested_at=t,purge_after=barrier
    WHERE x.id=p_project_id AND x.owner_id=auth.uid();
  RETURN QUERY SELECT 'deleting'::text,p.version+1,barrier;
END;
$request_delete$;
CREATE OR REPLACE FUNCTION public.delete_owned_project(p_project_id uuid,p_expected_revision integer)
RETURNS TABLE(state text,revision integer,purge_after timestamptz)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $delete_wrapper$
  SELECT * FROM project_private.delete_owned_project(p_project_id,p_expected_revision);
$delete_wrapper$;

CREATE OR REPLACE FUNCTION project_private.project_deletion_status(p_project_id uuid)
RETURNS TABLE(state text,revision integer,purge_after timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $deletion_status$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  RETURN QUERY SELECT d.state,d.request_revision+1,d.purge_after FROM project_private.project_deletions d
    WHERE d.project_id=p_project_id AND d.owner_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
END;
$deletion_status$;
CREATE OR REPLACE FUNCTION public.project_deletion_status(p_project_id uuid)
RETURNS TABLE(state text,revision integer,purge_after timestamptz)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $status_wrapper$
  SELECT * FROM project_private.project_deletion_status(p_project_id);
$status_wrapper$;

-- Postgres-only implementation. The service-only public definer wrapper below
-- delegates here without granting service_role any private function/table access.
CREATE OR REPLACE FUNCTION project_private.purge_deleted_projects(
  p_project_ids uuid[],p_storage_reconciled_at timestamptz,p_batch_size integer DEFAULT 25)
RETURNS TABLE(project_id uuid,outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $purge$
DECLARE d project_private.project_deletions%rowtype; t timestamptz;
BEGIN
  PERFORM project_private.deletion_gate();
  t:=pg_catalog.clock_timestamp();
  IF p_project_ids IS NULL OR pg_catalog.cardinality(p_project_ids) NOT BETWEEN 1 AND 100
    OR pg_catalog.array_position(p_project_ids,NULL) IS NOT NULL
    OR p_batch_size IS NULL OR p_batch_size NOT BETWEEN 1 AND 100
    OR p_storage_reconciled_at IS NULL OR NOT pg_catalog.isfinite(p_storage_reconciled_at)
    OR p_storage_reconciled_at>t THEN RAISE EXCEPTION 'PROJECT_PURGE_VALIDATION'; END IF;
  FOR d IN SELECT x.* FROM project_private.project_deletions x
    WHERE x.project_id=ANY(p_project_ids) ORDER BY x.owner_id,x.project_id LIMIT p_batch_size FOR UPDATE SKIP LOCKED
  LOOP
    project_id:=d.project_id;
    IF d.state='purged' THEN outcome:='purged'; RETURN NEXT; CONTINUE; END IF;
    IF d.purge_after>t OR p_storage_reconciled_at<d.purge_after THEN
      outcome:='BARRIER_PENDING'; RETURN NEXT; CONTINUE;
    END IF;
    PERFORM 1 FROM public.projects p WHERE p.id=d.project_id AND p.owner_id=d.owner_id
      AND p.deletion_requested_at=d.requested_at AND p.purge_after=d.purge_after FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_PURGE_STATE_DRIFT'; END IF;
    PERFORM 1 FROM public.transcription_jobs j WHERE j.project_id=d.project_id ORDER BY j.id FOR UPDATE;
    IF (SELECT count(*) FROM public.transcription_jobs j WHERE j.project_id=d.project_id)<>d.job_count OR EXISTS(SELECT 1 FROM public.transcription_jobs j WHERE j.project_id=d.project_id AND (
      j.owner_id<>d.owner_id OR j.status IN ('reserved','uploading','queued','processing')
      OR j.cleanup_pending OR j.audio_path IS NOT NULL OR j.cleanup_claim_token IS NOT NULL OR j.cleanup_claimed_until IS NOT NULL
      OR j.lease_owner IS NOT NULL OR j.lease_expiry IS NOT NULL OR j.retry_available_until IS NOT NULL
      OR j.usage_reservation_released_at IS NULL
      OR (j.status='completed' AND j.usage_completion_recorded_at IS NULL)
      OR (j.storage_reserved_bytes>0 AND j.storage_budget_released_at IS NULL)
      OR j.result_document IS NOT NULL OR j.result_metadata IS NOT NULL
      OR NOT EXISTS(SELECT 1 FROM public.user_usage_daily u WHERE u.user_id=d.owner_id AND u.usage_date=(j.created_at AT TIME ZONE 'utc')::date)
      OR EXISTS(SELECT 1 FROM public.transcription_execution_slots s WHERE s.job_id=j.id)
    )) OR EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='transcription-audio'
      AND pg_catalog.starts_with(o.name,d.owner_id::text||'/'||d.project_id::text||'/')) THEN
      UPDATE project_private.project_deletions x SET failure_count=least(x.failure_count::bigint+1,2147483647)::integer,
        failure_code='INVARIANT_BLOCKED' WHERE x.owner_id=d.owner_id AND x.project_id=d.project_id;
      outcome:='INVARIANT_BLOCKED'; RETURN NEXT; CONTINUE;
    END IF;
    -- Input is a trusted worker attestation of a FINAL post-barrier Storage pass.
    -- Catalog object absence is supplemental; F1 does not implement that worker.
    UPDATE project_private.project_deletions x SET state='deleted',reconciled_at=p_storage_reconciled_at,
      deleted_at=t,failure_code=NULL WHERE x.owner_id=d.owner_id AND x.project_id=d.project_id;
    UPDATE public.projects p SET deleted_at=t WHERE p.id=d.project_id AND p.owner_id=d.owner_id;
    DELETE FROM public.transcription_execution_slots s USING public.transcription_jobs j
      WHERE s.job_id=j.id AND j.project_id=d.project_id AND j.owner_id=d.owner_id;
    DELETE FROM public.transcription_jobs j WHERE j.project_id=d.project_id AND j.owner_id=d.owner_id;
    DELETE FROM public.projects p WHERE p.id=d.project_id AND p.owner_id=d.owner_id;
    UPDATE project_private.project_deletions x SET state='purged',purged_at=t
      WHERE x.owner_id=d.owner_id AND x.project_id=d.project_id;
    outcome:='purged'; RETURN NEXT;
  END LOOP;
END;
$purge$;
CREATE OR REPLACE FUNCTION public.purge_deleted_projects(
  p_project_ids uuid[],p_storage_reconciled_at timestamptz,p_batch_size integer DEFAULT 25)
RETURNS TABLE(project_id uuid,outcome text)
LANGUAGE sql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $purge_wrapper$
  SELECT * FROM project_private.purge_deleted_projects(p_project_ids,p_storage_reconciled_at,p_batch_size);
$purge_wrapper$;

CREATE OR REPLACE FUNCTION project_private.project_deletion_ops()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $ops$
  SELECT pg_catalog.jsonb_build_object(
    'deleting',count(*) FILTER(WHERE d.state='deleting'),
    'over_two_hours',count(*) FILTER(WHERE d.state='deleting' AND d.requested_at<pg_catalog.now()-interval '2 hours'),
    'over_24_hours',count(*) FILTER(WHERE d.state='deleting' AND d.requested_at<pg_catalog.now()-interval '24 hours'),
    'overdue_barrier',count(*) FILTER(WHERE d.state='deleting' AND d.purge_after<pg_catalog.now()),
    'blocked',count(*) FILTER(WHERE d.failure_code IS NOT NULL),
    'unreleased_usage',(SELECT count(*) FROM public.transcription_jobs j JOIN public.projects p ON p.id=j.project_id WHERE p.deletion_requested_at IS NOT NULL AND j.usage_reservation_released_at IS NULL),
    'unreleased_storage',(SELECT count(*) FROM public.transcription_jobs j JOIN public.projects p ON p.id=j.project_id WHERE p.deletion_requested_at IS NOT NULL AND j.storage_reserved_bytes>0 AND j.storage_budget_released_at IS NULL),
    'owner_mismatches',(SELECT count(*) FROM public.transcription_jobs j JOIN public.projects p ON p.id=j.project_id WHERE j.owner_id<>p.owner_id),
    'purged_with_project',count(*) FILTER(WHERE d.state='purged' AND EXISTS(SELECT 1 FROM public.projects p WHERE p.id=d.project_id)),
    'missing_project',count(*) FILTER(WHERE d.state<>'purged' AND NOT EXISTS(SELECT 1 FROM public.projects p WHERE p.id=d.project_id AND p.owner_id=d.owner_id)),
    'sample_ids',coalesce((SELECT pg_catalog.jsonb_agg(x.project_id) FROM (
      SELECT q.project_id FROM project_private.project_deletions q WHERE q.state='deleting'
      ORDER BY q.requested_at,q.project_id LIMIT 100) x),'[]'::jsonb))
  FROM project_private.project_deletions d;
$ops$;
CREATE OR REPLACE FUNCTION public.project_deletion_ops()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $ops_wrapper$
  SELECT project_private.project_deletion_ops();
$ops_wrapper$;

CREATE OR REPLACE FUNCTION project_private.create_owned_project(p_title text)
RETURNS TABLE(id uuid, title text, updated_at timestamptz, version integer, status text, source_metadata jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
DECLARE owner_uid uuid := auth.uid(); normalized text;
BEGIN
  PERFORM project_private.deletion_gate();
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
$$;

CREATE OR REPLACE FUNCTION project_private.rename_owned_project(p_project_id uuid,p_expected_revision integer,p_title text)
RETURNS TABLE(id uuid, title text, updated_at timestamptz, version integer, status text, source_metadata jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
DECLARE owner_uid uuid := auth.uid(); existing record; normalized text;
BEGIN
  PERFORM project_private.deletion_gate();
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  SELECT p.id,p.title,p.version INTO existing FROM public.projects AS p
    WHERE p.id=p_project_id AND p.owner_id = auth.uid() AND p.deletion_requested_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  -- Decide ownership before disclosing revision or input conflicts.
  IF p_expected_revision IS NULL OR p_expected_revision < 1 THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  IF existing.version <> p_expected_revision THEN RAISE EXCEPTION 'PROJECT_REVISION_CONFLICT'; END IF;
  IF p_title IS NULL OR p_title ~ U&'[\0001-\001F\007F-\009F\2028\2029]' THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  normalized := pg_catalog.btrim(p_title, U&' \00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\202F\205F\3000\FEFF');
  IF pg_catalog.char_length(normalized) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  IF existing.title = normalized THEN
    RETURN QUERY SELECT p.id,p.title,p.updated_at,p.version,p.status,p.source_metadata
      FROM public.projects AS p WHERE p.id=p_project_id AND p.owner_id = auth.uid() AND p.deletion_requested_at IS NULL;
    RETURN;
  END IF;
  IF existing.version = 2147483647 THEN RAISE EXCEPTION 'PROJECT_REVISION_CONFLICT'; END IF;
  RETURN QUERY UPDATE public.projects AS p SET title=normalized,version=p.version+1
    WHERE p.id=p_project_id AND p.owner_id = auth.uid() AND p.deletion_requested_at IS NULL
    RETURNING p.id,p.title,p.updated_at,p.version,p.status,p.source_metadata;
END;
$$;

CREATE OR REPLACE FUNCTION project_private.duplicate_owned_project(p_project_id uuid)
RETURNS TABLE(id uuid, title text, updated_at timestamptz, version integer, status text, source_metadata jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
DECLARE owner_uid uuid := auth.uid(); source_row record; copy_title text;
BEGIN
  PERFORM project_private.deletion_gate();
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_uid::text, 5371));
  SELECT p.title,p.caption_document,p.document_schema_version,p.source_metadata INTO source_row
    FROM public.projects AS p WHERE p.id=p_project_id AND p.owner_id = owner_uid AND p.deletion_requested_at IS NULL FOR SHARE;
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
$$;

CREATE OR REPLACE FUNCTION project_private.save_owned_project(
  p_project_id uuid, p_expected_revision integer, p_document jsonb,
  p_document_schema_version integer, p_title text, p_source_metadata jsonb)
RETURNS TABLE(revision integer, updated_at timestamptz, changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
DECLARE owner_uid uuid := auth.uid(); existing record; retained_identity jsonb;
BEGIN
  PERFORM project_private.deletion_gate();
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  SELECT p.source_metadata,p.source_fingerprint INTO existing FROM public.projects AS p
    WHERE p.id=p_project_id AND p.owner_id = auth.uid() AND p.deletion_requested_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  retained_identity := existing.source_fingerprint;
  IF existing.source_metadata IS DISTINCT FROM p_source_metadata THEN retained_identity := NULL; END IF;
  RETURN QUERY SELECT * FROM project_private.save_owned_project_v2(
    p_project_id,p_expected_revision,p_document,p_document_schema_version,p_title,p_source_metadata,retained_identity);
END;
$$;

CREATE OR REPLACE FUNCTION project_private.save_owned_project_v2(
  p_project_id uuid, p_expected_revision integer, p_document jsonb,
  p_document_schema_version integer, p_title text, p_source_metadata jsonb, p_source_fingerprint jsonb)
RETURNS TABLE(revision integer, updated_at timestamptz, changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
DECLARE owner_uid uuid := auth.uid(); existing record; normalized text;
  document_keys text[] := ARRAY['version','cues','globalStyle','position','highlight','wordTiming','transition','wordGrouping','safeZone','selectedCueId','timelineZoom'];
  field_name text; max_value numeric;
BEGIN
  PERFORM project_private.deletion_gate();
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  SELECT p.version,p.updated_at,p.caption_document,p.document_schema_version,p.title,p.source_metadata,p.source_fingerprint
    INTO existing FROM public.projects AS p
    WHERE p.id=p_project_id AND p.owner_id = auth.uid() AND p.deletion_requested_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  -- Ownership precedes revision and all payload diagnostics.
  IF p_expected_revision IS NULL OR p_expected_revision < 1 THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  IF existing.version <> p_expected_revision THEN RAISE EXCEPTION 'PROJECT_REVISION_CONFLICT'; END IF;
  IF p_source_fingerprint IS NOT NULL THEN
    IF pg_catalog.jsonb_typeof(p_source_fingerprint) IS DISTINCT FROM 'object'
      OR NOT (p_source_fingerprint ?& ARRAY['version','size','lastModified','duration','width','height','rotation','videoCodec','audioCodec','sampleSha256'])
      OR (p_source_fingerprint - ARRAY['version','size','lastModified','duration','width','height','rotation','videoCodec','audioCodec','sampleSha256']) <> '{}'::jsonb
      OR pg_catalog.octet_length(pg_catalog.convert_to(p_source_fingerprint::text,'UTF8')) > 4096
      THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
    IF NOT COALESCE((p_source_fingerprint->'version'='"v1"'::jsonb
      AND pg_catalog.jsonb_typeof(p_source_fingerprint->'sampleSha256')='string'
      AND p_source_fingerprint->>'sampleSha256' ~ '^[0-9a-f]{64}$'
      AND pg_catalog.jsonb_typeof(p_source_fingerprint->'videoCodec')='string'
      AND p_source_fingerprint->>'videoCodec' ~ '^[A-Za-z0-9._-]{1,128}$'
      AND pg_catalog.jsonb_typeof(p_source_fingerprint->'audioCodec')='string'
      AND p_source_fingerprint->>'audioCodec' ~ '^[A-Za-z0-9._-]{1,128}$'),false)
      THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
    FOREACH field_name IN ARRAY ARRAY['size','lastModified','duration','width','height','rotation'] LOOP
      IF pg_catalog.jsonb_typeof(p_source_fingerprint->field_name) IS DISTINCT FROM 'number'
        THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
      IF (p_source_fingerprint->>field_name)::numeric < 0
        OR (p_source_fingerprint->>field_name)::numeric > 9007199254740991
        THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
      IF field_name <> 'duration' AND (p_source_fingerprint->>field_name)::numeric <> pg_catalog.trunc((p_source_fingerprint->>field_name)::numeric)
        THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
    END LOOP;
    IF (p_source_fingerprint->>'duration')::numeric <= 0
      OR (p_source_fingerprint->>'width')::numeric NOT BETWEEN 1 AND 100000
      OR (p_source_fingerprint->>'height')::numeric NOT BETWEEN 1 AND 100000
      OR (p_source_fingerprint->>'rotation')::numeric NOT IN (0,90,180,270)
      THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  END IF;
  IF p_document_schema_version IS DISTINCT FROM 17
    OR pg_catalog.jsonb_typeof(p_document) IS DISTINCT FROM 'object'
    OR (p_document->'version') IS DISTINCT FROM '17'::jsonb
    THEN RAISE EXCEPTION 'PROJECT_DOCUMENT_INVALID'; END IF;
  IF pg_catalog.octet_length(pg_catalog.convert_to(p_document::text,'UTF8')) > 2097152
    THEN RAISE EXCEPTION 'PROJECT_DOCUMENT_TOO_LARGE'; END IF;
  IF NOT (p_document ?& document_keys) OR (p_document - document_keys) <> '{}'::jsonb
    OR pg_catalog.jsonb_typeof(p_document->'cues') IS DISTINCT FROM 'array'
    OR pg_catalog.jsonb_typeof(p_document->'globalStyle') IS DISTINCT FROM 'object'
    OR pg_catalog.jsonb_typeof(p_document->'position') IS DISTINCT FROM 'object'
    OR pg_catalog.jsonb_typeof(p_document->'highlight') IS DISTINCT FROM 'object'
    OR pg_catalog.jsonb_typeof(p_document->'wordTiming') IS DISTINCT FROM 'object'
    OR pg_catalog.jsonb_typeof(p_document->'transition') IS DISTINCT FROM 'object'
    OR pg_catalog.jsonb_typeof(p_document->'safeZone') IS DISTINCT FROM 'boolean'
    OR pg_catalog.jsonb_typeof(p_document->'timelineZoom') IS DISTINCT FROM 'number'
    OR pg_catalog.jsonb_typeof(p_document->'selectedCueId') NOT IN ('null','string')
    OR pg_catalog.jsonb_typeof(p_document->'wordGrouping') NOT IN ('null','string','number')
    THEN RAISE EXCEPTION 'PROJECT_DOCUMENT_INVALID'; END IF;
  -- Coarse cue/word container checks, not a second timing/rendering validator.
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_document->'cues') AS cue(value)
    WHERE pg_catalog.jsonb_typeof(cue.value) IS DISTINCT FROM 'object'
      OR pg_catalog.jsonb_typeof(cue.value->'words') IS DISTINCT FROM 'array')
    THEN RAISE EXCEPTION 'PROJECT_DOCUMENT_INVALID'; END IF;
  IF p_title IS NULL OR p_title ~ U&'[\0001-\001F\007F-\009F\2028\2029]'
    THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  normalized := pg_catalog.btrim(p_title, U&' \00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\202F\205F\3000\FEFF');
  IF pg_catalog.char_length(normalized) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  IF pg_catalog.jsonb_typeof(p_source_metadata) IS DISTINCT FROM 'object'
    OR (p_source_metadata - ARRAY['fileName','duration','width','height','container']) <> '{}'::jsonb
    OR pg_catalog.octet_length(pg_catalog.convert_to(p_source_metadata::text,'UTF8')) > 4096
    THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  IF p_source_metadata ? 'fileName' THEN
    IF pg_catalog.jsonb_typeof(p_source_metadata->'fileName') IS DISTINCT FROM 'string'
      OR pg_catalog.char_length(p_source_metadata->>'fileName') NOT BETWEEN 1 AND 255
      OR (p_source_metadata->>'fileName') ~ U&'[\0001-\001F\007F-\009F\2028\2029]'
      OR (p_source_metadata->>'fileName') ~ '[/:]'
      OR pg_catalog.strpos(p_source_metadata->>'fileName',pg_catalog.chr(92)) > 0
      THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  END IF;
  IF p_source_metadata ? 'container' THEN
    IF pg_catalog.jsonb_typeof(p_source_metadata->'container') IS DISTINCT FROM 'string'
      OR (p_source_metadata->>'container') NOT IN ('video/mp4','video/quicktime','video/webm')
      THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  END IF;
  FOREACH field_name IN ARRAY ARRAY['duration','width','height'] LOOP
    max_value := CASE WHEN field_name='duration' THEN 86400 ELSE 100000 END;
    IF p_source_metadata ? field_name THEN
      IF pg_catalog.jsonb_typeof(p_source_metadata->field_name) IS DISTINCT FROM 'number'
        THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
      IF (p_source_metadata->>field_name)::numeric <= 0
        OR (p_source_metadata->>field_name)::numeric > max_value
        OR (field_name <> 'duration' AND (p_source_metadata->>field_name)::numeric <> pg_catalog.trunc((p_source_metadata->>field_name)::numeric))
        THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
    END IF;
  END LOOP;
  IF existing.caption_document = p_document AND existing.document_schema_version = p_document_schema_version
    AND existing.title = normalized AND existing.source_metadata = p_source_metadata
    AND existing.source_fingerprint IS NOT DISTINCT FROM p_source_fingerprint THEN
    RETURN QUERY SELECT existing.version::integer,existing.updated_at::timestamptz,false;
    RETURN;
  END IF;
  IF existing.version = 2147483647 THEN RAISE EXCEPTION 'PROJECT_REVISION_OVERFLOW'; END IF;
  RETURN QUERY UPDATE public.projects AS p
    SET caption_document=p_document,document_schema_version=p_document_schema_version,
      title=normalized,source_metadata=p_source_metadata,source_fingerprint=p_source_fingerprint,version=p.version+1
    WHERE p.id=p_project_id AND p.owner_id = auth.uid() AND p.deletion_requested_at IS NULL
    RETURNING p.version,p.updated_at,true;
END;
$$;

CREATE OR REPLACE FUNCTION public.reserve_transcription_job(
  p_user_id uuid,
  p_project_id uuid,
  p_expected_audio_bytes bigint,
  p_idempotency_key uuid,
  p_model text
)
returns table (
  outcome_code text,
  reserved_job_id uuid,
  reserved_project_id uuid,
  reserved_audio_path text,
  reserved_expected_audio_bytes bigint,
  reserved_status text,
  reserved_upload_deadline_at timestamptz,
  reserved_expires_at timestamptz,
  replayed boolean
)
language plpgsql
security definer
set search_path = '' SET lock_timeout = '5s' AS $$
declare
  v_now timestamptz := clock_timestamp();
  v_config public.transcription_reservation_config%rowtype;
  v_existing public.transcription_jobs%rowtype;
  v_active public.transcription_jobs%rowtype;
  v_usage public.user_usage_daily%rowtype;
  v_capacity public.transcription_storage_capacity%rowtype;
  v_job_id uuid;
  v_path text;
  v_attempts integer;
BEGIN
  PERFORM project_private.deletion_gate();
  if p_user_id is null
    or p_project_id is null
    or p_idempotency_key is null
    or p_expected_audio_bytes is null
    or p_expected_audio_bytes <= 0
    or p_model is null
    or btrim(p_model) = '' then
    outcome_code := 'INVALID_REQUEST'; replayed := false; return next; return;
  end if;

  perform 1 from public.profiles as p where p.id = p_user_id for update;
  if not found then
    outcome_code := 'PROJECT_NOT_FOUND'; replayed := false; return next; return;
  end if;


  perform 1 from public.projects p where p.id=p_project_id and p.owner_id=p_user_id and p.deletion_requested_at is null;
  if not found then outcome_code := 'PROJECT_NOT_FOUND'; replayed := false; return next; return; end if;
  select tj.* into v_existing
  from public.transcription_jobs as tj
  where tj.owner_id = p_user_id and tj.idempotency_key = p_idempotency_key
  for update;

  if found then
    if v_existing.project_id = p_project_id
      and v_existing.expected_audio_bytes = p_expected_audio_bytes
      and v_existing.model = p_model
      and v_existing.status in ('reserved', 'uploading')
      and v_existing.audio_path is not null
      and v_existing.upload_deadline_at > v_now then
      outcome_code := 'RESERVED';
      reserved_job_id := v_existing.id;
      reserved_project_id := v_existing.project_id;
      reserved_audio_path := v_existing.audio_path;
      reserved_expected_audio_bytes := v_existing.expected_audio_bytes;
      reserved_status := v_existing.status;
      reserved_upload_deadline_at := v_existing.upload_deadline_at;
      reserved_expires_at := v_existing.expires_at;
      replayed := true;
    else
      outcome_code := 'IDEMPOTENCY_CONFLICT'; replayed := false;
    end if;
    return next; return;
  end if;

  select c.* into strict v_config
  from public.transcription_reservation_config as c
  where c.singleton for update;

  select count(*)::integer into v_attempts
  from public.transcription_reservation_attempts as a
  where a.owner_id = p_user_id
    and a.attempted_at > v_now - make_interval(secs => v_config.rate_limit_window_seconds);
  if v_attempts >= v_config.rate_limit_count then
    outcome_code := 'RATE_LIMITED'; replayed := false; return next; return;
  end if;
  insert into public.transcription_reservation_attempts (owner_id, attempted_at)
  values (p_user_id, v_now);

  perform 1 from public.projects as p
  where p.id = p_project_id and p.owner_id = p_user_id and p.deletion_requested_at is null for update;
  if not found then
    outcome_code := 'PROJECT_NOT_FOUND'; replayed := false; return next; return;
  end if;
  if p_expected_audio_bytes > v_config.audio_byte_ceiling then
    outcome_code := 'AUDIO_TOO_LARGE'; replayed := false; return next; return;
  end if;

  select tj.* into v_active
  from public.transcription_jobs as tj
  where tj.owner_id = p_user_id
    and tj.status in ('reserved', 'uploading', 'queued', 'processing')
  for update;

  if found then
    if v_active.status in ('reserved', 'uploading')
      and v_active.upload_deadline_at is not null
      and v_active.upload_deadline_at <= v_now then
      update public.transcription_jobs
      set status = 'expired', error_code = 'UPLOAD_TIMEOUT', cleanup_pending = true,
          cleanup_attempt_count = 0, cleanup_last_error_code = null,
          cleanup_next_attempt_at = v_now, cleanup_operator_alert = false,
          cleanup_claim_token = null, cleanup_claimed_until = null,
          usage_reservation_released_at = coalesce(usage_reservation_released_at, v_now),
          updated_at = v_now
      where id = v_active.id and status in ('reserved', 'uploading');
      if v_active.usage_reservation_released_at is null then
        update public.user_usage_daily
        set reserved_count = greatest(0, reserved_count - 1),
            reserved_audio_bytes = greatest(0, reserved_audio_bytes - v_active.expected_audio_bytes),
            updated_at = v_now
        where user_id = v_active.owner_id
          and usage_date = (v_active.created_at at time zone 'utc')::date;
      end if;
    else
      outcome_code := 'ACTIVE_JOB_EXISTS'; replayed := false; return next; return;
    end if;
  end if;

  update public.transcription_jobs
  set retry_available_until = null,
      cleanup_next_attempt_at = v_now,
      updated_at = v_now
  where owner_id = p_user_id
    and status in ('failed', 'timed_out')
    and attempt_count = 1
    and retry_available_until is not null;

  insert into public.user_usage_daily (user_id, usage_date)
  values (p_user_id, (v_now at time zone 'utc')::date)
  on conflict (user_id, usage_date) do nothing;
  select u.* into strict v_usage from public.user_usage_daily as u
  where u.user_id = p_user_id
    and u.usage_date = (v_now at time zone 'utc')::date for update;

  if v_config.daily_job_limit is not null
    and v_usage.reserved_count + v_usage.completed_count >= v_config.daily_job_limit then
    outcome_code := 'DAILY_QUOTA_EXCEEDED'; replayed := false; return next; return;
  end if;
  if v_config.daily_audio_byte_limit is not null
    and v_usage.reserved_audio_bytes + v_usage.completed_audio_bytes
      + p_expected_audio_bytes > v_config.daily_audio_byte_limit then
    outcome_code := 'DAILY_QUOTA_EXCEEDED'; replayed := false; return next; return;
  end if;

  select c.* into strict v_capacity
  from public.transcription_storage_capacity as c where c.singleton for update;
  if v_capacity.reserved_bytes + v_config.audio_byte_ceiling > v_config.storage_budget_bytes then
    outcome_code := 'STORAGE_BUDGET_EXCEEDED'; replayed := false; return next; return;
  end if;

  v_job_id := gen_random_uuid();
  v_path := p_user_id::text || '/' || p_project_id::text || '/' || v_job_id::text || '/audio';
  insert into public.transcription_jobs (
    id, owner_id, project_id, audio_path, expected_audio_bytes, status, model,
    idempotency_key, upload_deadline_at, expires_at, storage_reserved_bytes,
    requested_at, created_at, updated_at
  ) values (
    v_job_id, p_user_id, p_project_id, v_path, p_expected_audio_bytes,
    'reserved', p_model, p_idempotency_key,
    v_now + make_interval(secs => v_config.active_upload_slot_seconds),
    v_now + make_interval(secs => v_config.orphan_retention_seconds),
    v_config.audio_byte_ceiling, v_now, v_now, v_now
  );
  update public.user_usage_daily
  set reserved_count = reserved_count + 1,
      reserved_audio_bytes = reserved_audio_bytes + p_expected_audio_bytes,
      updated_at = v_now
  where user_id = p_user_id and usage_date = (v_now at time zone 'utc')::date;
  update public.transcription_storage_capacity
  set reserved_bytes = reserved_bytes + v_config.audio_byte_ceiling, updated_at = v_now
  where singleton;

  outcome_code := 'RESERVED'; reserved_job_id := v_job_id;
  reserved_project_id := p_project_id; reserved_audio_path := v_path;
  reserved_expected_audio_bytes := p_expected_audio_bytes; reserved_status := 'reserved';
  reserved_upload_deadline_at := v_now + make_interval(secs => v_config.active_upload_slot_seconds);
  reserved_expires_at := v_now + make_interval(secs => v_config.orphan_retention_seconds);
  replayed := false; return next;
end;
$$;

CREATE OR REPLACE FUNCTION public.reserve_transcription_media(
  p_user_id uuid, p_project_id uuid, p_expected_audio_bytes bigint,
  p_idempotency_key uuid, p_model text, p_source_bytes bigint,
  p_source_type text, p_duration_seconds double precision
) returns table (
  outcome_code text, reserved_job_id uuid, reserved_project_id uuid,
  reserved_audio_path text, reserved_expected_audio_bytes bigint,
  reserved_status text, reserved_upload_deadline_at timestamptz,
  reserved_expires_at timestamptz, replayed boolean
) language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
declare r record; j public.transcription_jobs%rowtype;
BEGIN
  PERFORM project_private.deletion_gate();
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

CREATE OR REPLACE FUNCTION public.claim_transcription_job(
  p_user_id uuid, p_job_id uuid, p_lease_owner text
)
returns table (
  outcome_code text, claimed_audio_path text, claimed_project_id uuid,
  claimed_expected_audio_bytes bigint, claimed_actual_audio_bytes bigint,
  claimed_model text, claimed_attempt_count integer, claimed_lease_expiry timestamptz,
  persisted_result jsonb, persisted_metadata jsonb,
  persisted_cleanup_pending boolean
)
language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_audio_ceiling bigint;
  v_object_size bigint;
  v_object_mime text;
BEGIN
  PERFORM project_private.deletion_gate();
  if p_user_id is null or p_job_id is null or coalesce(btrim(p_lease_owner), '') = '' then
    outcome_code := 'INVALID_REQUEST'; return next; return;
  end if;
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id and tj.owner_id = p_user_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  perform 1 from public.projects as p
  where p.id = v_job.project_id and p.owner_id = p_user_id and p.deletion_requested_at is null;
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

CREATE OR REPLACE FUNCTION public.retry_transcription_job(
  p_user_id uuid, p_job_id uuid, p_lease_owner text
)
returns table (
  outcome_code text, claimed_audio_path text, claimed_project_id uuid,
  claimed_expected_audio_bytes bigint, claimed_actual_audio_bytes bigint,
  claimed_model text, claimed_attempt_count integer, claimed_lease_expiry timestamptz
)
language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_audio_ceiling bigint;
  v_object_size bigint;
  v_object_mime text;
BEGIN
  PERFORM project_private.deletion_gate();
  if p_user_id is null or p_job_id is null or coalesce(btrim(p_lease_owner), '') = '' then
    outcome_code := 'INVALID_REQUEST'; return next; return;
  end if;
  perform 1 from public.profiles as p where p.id = p_user_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id and tj.owner_id = p_user_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  if v_job.status = 'processing' then outcome_code := 'ALREADY_PROCESSING'; return next; return; end if;
  if v_job.status not in ('failed', 'timed_out') or v_job.attempt_count <> 1
    or v_job.retry_available_until is null or v_job.retry_available_until <= v_now
    or v_job.audio_path is null or not v_job.cleanup_pending
    or (v_job.cleanup_claimed_until is not null and v_job.cleanup_claimed_until > v_now) then
    outcome_code := 'RETRY_NOT_AVAILABLE'; return next; return;
  end if;
  if exists (
    select 1 from public.transcription_jobs as active
    where active.owner_id = p_user_id
      and active.id <> p_job_id
      and active.status in ('reserved', 'uploading', 'queued', 'processing')
  ) then outcome_code := 'RETRY_NOT_AVAILABLE'; return next; return; end if;
  perform 1 from public.projects as p
  where p.id = v_job.project_id and p.owner_id = p_user_id and p.deletion_requested_at is null;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  select c.audio_byte_ceiling into strict v_audio_ceiling
  from public.transcription_reservation_config as c where c.singleton;
  select case when coalesce(so.metadata ->> 'size', '') ~ '^[0-9]+$'
      then (so.metadata ->> 'size')::bigint end,
    lower(coalesce(so.metadata ->> 'mimetype', ''))
  into v_object_size, v_object_mime
  from storage.objects as so
  where so.bucket_id = 'transcription-audio' and so.name = v_job.audio_path;
  if not found then outcome_code := 'RETRY_NOT_AVAILABLE'; return next; return; end if;
  if v_object_mime <> 'audio/wav' or v_object_size is null
    or v_object_size <> v_job.expected_audio_bytes or v_object_size > v_audio_ceiling then
    outcome_code := 'RETRY_NOT_AVAILABLE'; return next; return;
  end if;
  update public.transcription_jobs
  set status = 'processing', actual_audio_bytes = v_object_size,
      attempt_count = 2, lease_owner = p_lease_owner,
      lease_expiry = v_now + make_interval(secs => 300),
      started_at = v_now, error_code = null, retry_available_until = null,
      cleanup_pending = false, cleanup_attempt_count = 0,
      cleanup_last_error_code = null, cleanup_next_attempt_at = null,
      cleanup_operator_alert = false, cleanup_claim_token = null,
      cleanup_claimed_until = null, updated_at = v_now
  where id = p_job_id;
  outcome_code := 'CLAIMED'; claimed_audio_path := v_job.audio_path;
  claimed_project_id := v_job.project_id;
  claimed_expected_audio_bytes := v_job.expected_audio_bytes;
  claimed_actual_audio_bytes := v_object_size; claimed_model := v_job.model;
  claimed_attempt_count := 2; claimed_lease_expiry := v_now + make_interval(secs => 300);
  return next;
exception when unique_violation then
  outcome_code := 'RETRY_NOT_AVAILABLE'; return next;
end;
$$;

CREATE OR REPLACE FUNCTION public.complete_transcription_job(
  p_job_id uuid, p_lease_owner text, p_result_document jsonb, p_result_metadata jsonb
)
returns table (
  outcome_code text, cleanup_audio_path text, cleanup_token uuid,
  stored_result jsonb, stored_metadata jsonb
)
language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_token uuid := gen_random_uuid();
BEGIN
  PERFORM project_private.deletion_gate();
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  if not exists(select 1 from public.projects p where p.id=v_job.project_id and p.owner_id=v_job.owner_id and p.deletion_requested_at is null) then
    outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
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

CREATE OR REPLACE FUNCTION public.fail_transcription_job(
  p_job_id uuid, p_lease_owner text, p_error_code text
)
returns table (
  outcome_code text, cleanup_audio_path text, cleanup_token uuid,
  retry_until timestamptz
)
language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_config public.transcription_reservation_config%rowtype;
  v_retry_until timestamptz;
  v_token uuid;
  v_error text;
BEGIN
  PERFORM project_private.deletion_gate();
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  if not exists(select 1 from public.projects p where p.id=v_job.project_id and p.owner_id=v_job.owner_id and p.deletion_requested_at is null) then
    outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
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

CREATE OR REPLACE FUNCTION public.acquire_transcription_slot(p_job_id uuid,p_lease_owner text)
returns text language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
declare j public.transcription_jobs%rowtype; cap integer;
BEGIN
  PERFORM project_private.deletion_gate();
  -- Every taker locks this singleton before counting: no double-take of last slot.
  select concurrency_limit into strict cap from public.transcription_execution_config where singleton for update;
  select * into j from public.transcription_jobs where id=p_job_id for update;
  if not exists(select 1 from public.projects p where p.id=j.project_id and p.owner_id=j.owner_id and p.deletion_requested_at is null) then return 'lost'; end if;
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

CREATE OR REPLACE FUNCTION public.release_transcription_slot(p_job_id uuid,p_lease_owner text)
returns void LANGUAGE plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
BEGIN
  PERFORM project_private.deletion_gate();
  delete from public.transcription_execution_slots where job_id=p_job_id and lease_owner=p_lease_owner;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_transcription_progress(p_job_id uuid,p_lease_owner text,p_phase text,p_attempt integer)
returns boolean language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
BEGIN
  PERFORM project_private.deletion_gate();
  if p_phase not in ('running','retrying') or p_attempt not between 1 and 4 then return false; end if;
  update public.transcription_jobs set execution_phase=p_phase,provider_attempt=p_attempt,updated_at=clock_timestamp()
  where id=p_job_id and exists(select 1 from public.projects p where p.id=public.transcription_jobs.project_id and p.deletion_requested_at is null) and status='processing' and lease_owner=p_lease_owner and lease_expiry > clock_timestamp();
  return found;
end $$;

CREATE OR REPLACE FUNCTION public.cancel_transcription_job(p_user_id uuid,p_job_id uuid)
returns text language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
declare j public.transcription_jobs%rowtype; t timestamptz := clock_timestamp();
BEGIN
  PERFORM project_private.deletion_gate();
  if not exists(select 1 from public.transcription_jobs x join public.projects p on p.id=x.project_id where x.id=p_job_id and x.owner_id=p_user_id and p.deletion_requested_at is null) then return 'JOB_NOT_FOUND'; end if;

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

CREATE OR REPLACE FUNCTION public.reject_transcription_upload(p_user_id uuid,p_job_id uuid,p_error_code text)
returns void language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
declare j public.transcription_jobs%rowtype;
BEGIN
  PERFORM project_private.deletion_gate();
  if not exists(select 1 from public.transcription_jobs x join public.projects p on p.id=x.project_id where x.id=p_job_id and x.owner_id=p_user_id and p.deletion_requested_at is null) then return; end if;

  perform 1 from public.profiles where id=p_user_id for update;
  select * into j from public.transcription_jobs where id=p_job_id and owner_id=p_user_id for update;
  if not found or j.status not in ('reserved','uploading','queued') then return; end if;
  perform public.cancel_transcription_job(p_user_id,p_job_id);
  update public.transcription_jobs set status='failed',error_code=case when p_error_code in
    ('AUDIO_TYPE_INVALID','AUDIO_SIZE_INVALID','AUDIO_TOO_LARGE','MEDIA_MISMATCH') then p_error_code else 'AUDIO_INVALID' end
  where id=p_job_id;
end $$;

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
set search_path = '' SET lock_timeout = '5s' AS $$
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

CREATE OR REPLACE FUNCTION public.mark_storage_cleanup_succeeded(
  p_job_id uuid,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = '' SET lock_timeout = '5s' AS $$
declare
  v_reserved_bytes bigint;
  v_already_released boolean;
BEGIN
  PERFORM project_private.deletion_gate();
  if exists (select 1 from public.transcription_jobs j join public.projects p on p.id=j.project_id
    where j.id=p_job_id and p.deletion_requested_at is not null and p.purge_after>pg_catalog.clock_timestamp()) then return false; end if;

  select
    tj.storage_reserved_bytes,
    tj.storage_budget_released_at is not null
  into v_reserved_bytes, v_already_released
  from public.transcription_jobs as tj
  where tj.id = p_job_id
    and tj.cleanup_pending
    and tj.cleanup_claim_token = p_claim_token
  for update;

  if not found then
    return false;
  end if;

  update public.transcription_jobs
  set cleanup_pending = false,
      cleanup_last_error_code = null,
      cleanup_next_attempt_at = null,
      cleanup_operator_alert = false,
      cleanup_claim_token = null,
      cleanup_claimed_until = null,
      audio_path = null,
      storage_budget_released_at = coalesce(storage_budget_released_at, clock_timestamp()),
      updated_at = clock_timestamp()
  where id = p_job_id;

  if not v_already_released then
    update public.transcription_storage_capacity
    set reserved_bytes = greatest(0, reserved_bytes - v_reserved_bytes),
        updated_at = clock_timestamp()
    where singleton;
  end if;

  return true;
end;
$$;

CREATE OR REPLACE FUNCTION public.mark_storage_cleanup_failed(
  p_job_id uuid,
  p_claim_token uuid,
  p_error_code text
)
returns boolean
language plpgsql
security definer
set search_path = '' SET lock_timeout = '5s' AS $$
declare
  v_error_code text;
  v_updated boolean := false;
BEGIN
  PERFORM project_private.deletion_gate();
  v_error_code := case
    when p_error_code in (
      'STORAGE_DELETE_FAILED',
      'STORAGE_DELETE_EXCEPTION',
      'STORAGE_STATE_UPDATE_FAILED'
    ) then p_error_code
    else 'STORAGE_DELETE_FAILED'
  end;

  update public.transcription_jobs
  set cleanup_attempt_count = cleanup_attempt_count + 1,
      cleanup_last_error_code = v_error_code,
      cleanup_next_attempt_at = clock_timestamp() + make_interval(
        secs => least(
          3600,
          (60 * power(2, least(cleanup_attempt_count, 6)))::integer
        )
      ),
      cleanup_operator_alert = cleanup_operator_alert or cleanup_attempt_count + 1 >= 5,
      cleanup_claim_token = null,
      cleanup_claimed_until = null,
      updated_at = clock_timestamp()
  where id = p_job_id
    and cleanup_pending
    and cleanup_claim_token = p_claim_token;

  v_updated := found;
  return v_updated;
end;
$$;

CREATE OR REPLACE FUNCTION public.recover_stale_leases()
returns integer language plpgsql security definer set search_path = '' SET lock_timeout = '5s' AS $$
-- Deleting jobs are terminal; statement guards prevent reactivation; cleanup remains durable.

declare
  v_recovered_count integer := 0;
  v_now timestamptz := clock_timestamp();
  v_config public.transcription_reservation_config%rowtype;
  v_retry_until timestamptz;
  r record;
BEGIN
  PERFORM project_private.deletion_gate();
  delete from public.transcription_reservation_attempts
  where attempted_at < v_now - interval '1 day';
  select c.* into strict v_config from public.transcription_reservation_config as c
  where c.singleton;

  for r in
    select tj.* from public.transcription_jobs as tj
    where tj.status = 'processing' and tj.lease_expiry < v_now for update
  loop
    v_retry_until := null;
    if r.attempt_count = 1 and r.audio_path is not null and r.expires_at > v_now then
      v_retry_until := least(r.expires_at, v_now + make_interval(secs => v_config.retry_window_seconds));
    end if;
    update public.transcription_jobs
    set status = case when r.attempt_count = 1 then 'timed_out' else 'failed' end,
        error_code = case when r.attempt_count = 1 then 'LEASE_TIMEOUT' else 'RETRY_LEASE_TIMEOUT' end,
        lease_owner = null, lease_expiry = null,
        retry_available_until = v_retry_until,
        usage_reservation_released_at = coalesce(usage_reservation_released_at, v_now),
        cleanup_pending = audio_path is not null,
        cleanup_attempt_count = 0, cleanup_last_error_code = null,
        cleanup_next_attempt_at = case when audio_path is null then null else coalesce(v_retry_until, v_now) end,
        cleanup_operator_alert = false, cleanup_claim_token = null,
        cleanup_claimed_until = null, updated_at = v_now
    where id = r.id and status = 'processing';
    if r.usage_reservation_released_at is null then
      update public.user_usage_daily
      set reserved_count = greatest(0, reserved_count - 1),
          reserved_audio_bytes = greatest(0, reserved_audio_bytes - r.expected_audio_bytes),
          updated_at = v_now
      where user_id = r.owner_id
        and usage_date = (r.created_at at time zone 'utc')::date;
    end if;
    v_recovered_count := v_recovered_count + 1;
  end loop;

  for r in
    select tj.* from public.transcription_jobs as tj
    cross join public.transcription_reservation_config as c
    where c.singleton and tj.status in ('reserved', 'uploading')
      and coalesce(tj.upload_deadline_at,
        tj.created_at + make_interval(secs => c.active_upload_slot_seconds)) <= v_now
    for update of tj
  loop
    update public.transcription_jobs
    set status = 'expired', error_code = 'UPLOAD_TIMEOUT', cleanup_pending = true,
        cleanup_attempt_count = 0, cleanup_last_error_code = null,
        cleanup_next_attempt_at = v_now, cleanup_operator_alert = false,
        cleanup_claim_token = null, cleanup_claimed_until = null,
        usage_reservation_released_at = coalesce(usage_reservation_released_at, v_now),
        updated_at = v_now
    where id = r.id and status in ('reserved', 'uploading');
    if r.usage_reservation_released_at is null then
      update public.user_usage_daily
      set reserved_count = greatest(0, reserved_count - 1),
          reserved_audio_bytes = greatest(0, reserved_audio_bytes - r.expected_audio_bytes),
          updated_at = v_now
      where user_id = r.owner_id
        and usage_date = (r.created_at at time zone 'utc')::date;
    end if;
    v_recovered_count := v_recovered_count + 1;
  end loop;

  insert into public.cleanup_run_history (job_type, status, items_processed, error_details, executed_at)
  values ('lease_recovery', 'completed', v_recovered_count, null, clock_timestamp());
  return v_recovered_count;
exception when others then
  insert into public.cleanup_run_history (job_type, status, items_processed, error_details, executed_at)
  values ('lease_recovery', 'failed', 0, jsonb_build_object('error', SQLERRM), clock_timestamp());
  return -1;
end;
$$;

CREATE OR REPLACE FUNCTION project_private.guard_project_deletion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $guard_project$
BEGIN
  IF TG_OP='DELETE' THEN
    IF NOT EXISTS(SELECT 1 FROM project_private.project_deletions d
      WHERE d.project_id=OLD.id AND d.owner_id=OLD.owner_id AND d.state='deleted'
        AND d.reconciled_at>=d.purge_after AND d.deleted_at IS NOT NULL)
      OR OLD.deleted_at IS NULL OR OLD.purge_after>pg_catalog.clock_timestamp()
      OR EXISTS(SELECT 1 FROM public.transcription_jobs j WHERE j.project_id=OLD.id)
    THEN RAISE EXCEPTION 'PROJECT_DELETE_REQUIRES_VERIFIED_PURGE'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' AND OLD.deletion_requested_at IS NOT NULL THEN
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.id IS DISTINCT FROM OLD.id
      OR NEW.deletion_requested_at IS DISTINCT FROM OLD.deletion_requested_at
      OR NEW.purge_after IS DISTINCT FROM OLD.purge_after OR NEW.version<>OLD.version
      OR NEW.caption_document<>'{}'::jsonb OR NEW.document_schema_version IS NOT NULL
      OR NEW.source_metadata<>'{}'::jsonb OR NEW.source_fingerprint IS NOT NULL OR NEW.title<>'Deleted project'
    THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  END IF;
  IF NEW.deletion_requested_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM project_private.project_deletions d
    WHERE d.project_id=NEW.id AND d.owner_id=NEW.owner_id AND d.requested_at=NEW.deletion_requested_at AND d.purge_after=NEW.purge_after)
  THEN RAISE EXCEPTION 'PROJECT_DELETION_STATE_DRIFT'; END IF;
  IF NEW.deleted_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM project_private.project_deletions d WHERE d.project_id=NEW.id AND d.owner_id=NEW.owner_id AND d.state='deleted' AND d.deleted_at=NEW.deleted_at)
  THEN RAISE EXCEPTION 'PROJECT_DELETION_STATE_DRIFT'; END IF;
  RETURN NEW;
END;
$guard_project$;
CREATE OR REPLACE FUNCTION project_private.guard_job_deletion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $guard_job$
DECLARE deleting boolean;
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.status IN ('reserved','uploading','queued','processing') OR OLD.audio_path IS NOT NULL OR OLD.cleanup_pending
      OR OLD.cleanup_claim_token IS NOT NULL OR OLD.cleanup_claimed_until IS NOT NULL
      OR OLD.lease_owner IS NOT NULL OR OLD.lease_expiry IS NOT NULL OR OLD.retry_available_until IS NOT NULL
      OR OLD.usage_reservation_released_at IS NULL
      OR (OLD.status='completed' AND OLD.usage_completion_recorded_at IS NULL)
      OR (OLD.storage_reserved_bytes>0 AND OLD.storage_budget_released_at IS NULL)
      OR OLD.upload_deadline_at+pg_catalog.make_interval(secs=>project_private.deletion_capability_margin_seconds())>pg_catalog.clock_timestamp()
      OR EXISTS(SELECT 1 FROM public.transcription_execution_slots s WHERE s.job_id=OLD.id)
      OR EXISTS(SELECT 1 FROM project_private.project_deletions d WHERE d.project_id=OLD.project_id AND d.state<>'deleted')
    THEN RAISE EXCEPTION 'PROJECT_JOB_CLEANUP_UNFINISHED'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' AND (NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.id IS DISTINCT FROM OLD.id)
  THEN RAISE EXCEPTION 'PROJECT_JOB_OWNER_DRIFT'; END IF;
  SELECT p.deletion_requested_at IS NOT NULL INTO deleting FROM public.projects p
    WHERE p.id=NEW.project_id AND p.owner_id=NEW.owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  IF deleting AND (TG_OP='INSERT' OR NEW.status IN ('reserved','uploading','queued','processing')
    OR NEW.result_document IS NOT NULL OR NEW.result_metadata IS NOT NULL OR NEW.retry_available_until IS NOT NULL
    OR NEW.lease_owner IS NOT NULL OR NEW.lease_expiry IS NOT NULL)
  THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  RETURN NEW;
END;
$guard_job$;
CREATE OR REPLACE FUNCTION project_private.guard_account_deletion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $guard_account$
BEGIN
  -- Covers profiles deleted by auth.users CASCADE, not just application calls.
  IF EXISTS(SELECT 1 FROM public.projects p WHERE p.owner_id=OLD.id)
    OR EXISTS(SELECT 1 FROM public.transcription_jobs j WHERE j.owner_id=OLD.id)
    OR EXISTS(SELECT 1 FROM project_private.project_deletions d WHERE d.owner_id=OLD.id AND d.state<>'purged')
  THEN RAISE EXCEPTION 'PROJECT_ACCOUNT_DELETE_REQUIRES_PURGE'; END IF;
  RETURN OLD;
END;
$guard_account$;

-- Statement gates precede row locks for direct trusted DML as well as RPCs.
DO $statement_triggers$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['profiles','projects','transcription_jobs','transcription_execution_slots','user_usage_daily','transcription_storage_capacity','transcription_reservation_config','transcription_execution_config','transcription_reservation_attempts'] LOOP
    EXECUTE pg_catalog.format('DROP TRIGGER IF EXISTS phase5f_statement_gate ON public.%I',table_name);
    EXECUTE pg_catalog.format('CREATE TRIGGER phase5f_statement_gate BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION project_private.deletion_statement_gate()',table_name);
  END LOOP;
END;
$statement_triggers$;
DROP TRIGGER IF EXISTS phase5f_project_guard ON public.projects;
CREATE TRIGGER phase5f_project_guard BEFORE INSERT OR UPDATE OR DELETE ON public.projects FOR EACH ROW EXECUTE FUNCTION project_private.guard_project_deletion();
DROP TRIGGER IF EXISTS phase5f_job_guard ON public.transcription_jobs;
CREATE TRIGGER phase5f_job_guard BEFORE INSERT OR UPDATE OR DELETE ON public.transcription_jobs FOR EACH ROW EXECUTE FUNCTION project_private.guard_job_deletion();
DROP TRIGGER IF EXISTS phase5f_account_guard ON public.profiles;
CREATE TRIGGER phase5f_account_guard BEFORE DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION project_private.guard_account_deletion();

ALTER POLICY "Users can view their own projects" ON public.projects
  USING ((SELECT auth.uid())=owner_id AND deletion_requested_at IS NULL);
ALTER POLICY "Users can view their own transcription jobs" ON public.transcription_jobs
  USING ((SELECT auth.uid())=owner_id AND EXISTS(SELECT 1 FROM public.projects p WHERE p.id=project_id AND p.owner_id=(SELECT auth.uid()) AND p.deletion_requested_at IS NULL));

ALTER FUNCTION project_private.deletion_gate() OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.deletion_gate() FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION project_private.deletion_statement_gate() OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.deletion_statement_gate() FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION project_private.deletion_capability_margin_seconds() OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.deletion_capability_margin_seconds() FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION project_private.delete_owned_project(uuid,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.delete_owned_project(uuid,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION project_private.delete_owned_project(uuid,integer) TO authenticated;
ALTER FUNCTION public.delete_owned_project(uuid,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_owned_project(uuid,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_owned_project(uuid,integer) TO authenticated;
ALTER FUNCTION project_private.project_deletion_status(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.project_deletion_status(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION project_private.project_deletion_status(uuid) TO authenticated;
ALTER FUNCTION public.project_deletion_status(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.project_deletion_status(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_status(uuid) TO authenticated;
ALTER FUNCTION project_private.purge_deleted_projects(uuid[],timestamp with time zone,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.purge_deleted_projects(uuid[],timestamp with time zone,integer) FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION public.purge_deleted_projects(uuid[],timestamp with time zone,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.purge_deleted_projects(uuid[],timestamp with time zone,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.purge_deleted_projects(uuid[],timestamp with time zone,integer) TO service_role;
ALTER FUNCTION project_private.project_deletion_ops() OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.project_deletion_ops() FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION public.project_deletion_ops() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.project_deletion_ops() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_ops() TO service_role;
ALTER FUNCTION project_private.guard_project_deletion() OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.guard_project_deletion() FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION project_private.guard_job_deletion() OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.guard_job_deletion() FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION project_private.guard_account_deletion() OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.guard_account_deletion() FROM PUBLIC, anon, authenticated, service_role;
DO $policy_markers$
DECLARE p record;
BEGIN
  FOR p IN SELECT * FROM pg_catalog.pg_policy WHERE polcmd='r' AND polrelid IN ('public.projects'::regclass,'public.transcription_jobs'::regclass) LOOP
    EXECUTE pg_catalog.format('COMMENT ON POLICY %I ON %s IS %L',p.polname,p.polrelid::regclass,'phase5-f1:'||pg_catalog.md5(pg_catalog.pg_get_expr(p.polqual,p.polrelid)));
  END LOOP;
END;
$policy_markers$;

DO $final_catalog_checks$
DECLARE idx record; i record; expected_columns text[];
BEGIN
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
    WHERE n.nspname='project_private' AND c.relkind IN ('r','p') AND a.grantee<>c.relowner)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_attribute att ON att.attrelid=c.oid
      CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a WHERE n.nspname='project_private' AND a.grantee<>c.relowner)
  THEN RAISE EXCEPTION 'PROJECT_F1_FINAL_PRIVATE_GRANT_DRIFT'; END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
    WHERE n.nspname='project_private' AND a.grantee NOT IN ('postgres'::regrole,'authenticated'::regrole))
  THEN RAISE EXCEPTION 'PROJECT_F1_FINAL_PRIVATE_EXECUTE_DRIFT'; END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='project_private' AND p.proname IN ('deletion_gate','deletion_statement_gate','deletion_capability_margin_seconds','purge_deleted_projects','project_deletion_ops','guard_project_deletion','guard_job_deletion','guard_account_deletion')
      AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE'))
  THEN RAISE EXCEPTION 'PROJECT_F1_FINAL_WORKER_EXECUTE_DRIFT'; END IF;
  IF (SELECT relowner<>'postgres'::regrole OR NOT relrowsecurity FROM pg_catalog.pg_class WHERE oid='project_private.project_deletions'::regclass)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='project_private.project_deletions'::regclass AND contype='f')
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid='project_private.project_deletions'::regclass)
  THEN RAISE EXCEPTION 'PROJECT_F1_LEDGER_OWNER_FK_DRIFT'; END IF;
  FOR i IN SELECT * FROM (VALUES
    ('public.projects_deletion_due','public.projects',ARRAY['purge_after','id']::text[],'deletion_requested_atisnotnull'),
    ('project_private.project_deletions_due','project_private.project_deletions',ARRAY['purge_after','project_id']::text[],null)
  ) e(index_name,table_name,columns,predicate) LOOP
    SELECT x.*,pg_catalog.pg_get_expr(x.indpred,x.indrelid) AS predicate INTO idx FROM pg_catalog.pg_index x WHERE x.indexrelid=pg_catalog.to_regclass(i.index_name);
    IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_F1_INDEX_DRIFT'; END IF;
    SELECT array_agg(a.attname::text ORDER BY k.ordinality) INTO expected_columns FROM pg_catalog.unnest(idx.indkey) WITH ORDINALITY k(attnum,ordinality) JOIN pg_catalog.pg_attribute a ON a.attrelid=idx.indrelid AND a.attnum=k.attnum;
    IF idx.indrelid<>pg_catalog.to_regclass(i.table_name) OR NOT idx.indisvalid OR NOT idx.indisready OR idx.indisunique OR expected_columns IS DISTINCT FROM i.columns
      OR idx.indpred IS NULL OR idx.indexprs IS NOT NULL
    THEN RAISE EXCEPTION 'PROJECT_F1_INDEX_DRIFT'; END IF;
    IF i.predicate IS NOT NULL AND pg_catalog.regexp_replace(pg_catalog.lower(idx.predicate),'[[:space:]()]','','g')<>i.predicate
    THEN RAISE EXCEPTION 'PROJECT_F1_INDEX_PREDICATE_DRIFT'; END IF;
    IF i.predicate IS NULL AND pg_catalog.regexp_replace(pg_catalog.lower(idx.predicate),'[[:space:]()]','','g')<>$q$state='deleting'::text$q$
    THEN RAISE EXCEPTION 'PROJECT_F1_INDEX_PREDICATE_DRIFT'; END IF;
  END LOOP;
END;
$final_catalog_checks$;

DO $final_functions$
DECLARE e record; p record;
BEGIN
  FOR e IN SELECT * FROM (VALUES
 ('project_private.deletion_gate()',true,'3dc07d242b14c89e483819ef0ff9b5c1',false,false),
 ('project_private.deletion_statement_gate()',true,'c0a89d2960d74d6008ac7b3b36da6abe',false,false),
 ('project_private.deletion_capability_margin_seconds()',false,'930bd2ae77dced9df6e1bde1c46a216c',false,false),
 ('project_private.delete_owned_project(uuid,integer)',true,'a57720057cd9c04d4bfee7453a4c957a',true,false),
 ('public.delete_owned_project(uuid,integer)',false,'5e5025241c0f1eb1a0c459fcb6ffc098',true,false),
 ('project_private.project_deletion_status(uuid)',true,'5e5f9a933a263b2f415787fe9aa56fe9',true,false),
 ('public.project_deletion_status(uuid)',false,'6061065cb3716945f97d5068be7c75fc',true,false),
 ('project_private.purge_deleted_projects(uuid[],timestamp with time zone,integer)',true,'d475a8751deaa48069a71a4725bf2a6f',false,false),
 ('public.purge_deleted_projects(uuid[],timestamp with time zone,integer)',true,'186c95cfa6991587100ddc6103b6b4d8',false,true),
 ('project_private.project_deletion_ops()',true,'28a5eef3e56af61488586c682a282d4a',false,false),
 ('public.project_deletion_ops()',true,'a901732f03b7c88ec297037a79fd053e',false,true),
 ('project_private.create_owned_project(text)',true,'6905b42f462e5be108cf2c91d999dab9',true,false),
 ('project_private.rename_owned_project(uuid,integer,text)',true,'151a95ac62e322e34d05f5505a7dffb0',true,false),
 ('project_private.duplicate_owned_project(uuid)',true,'a03ca240df75b09fcc40ef5b879e40c3',true,false),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',true,'6769abc3053a8576e284f91915da73c9',true,false),
 ('project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)',true,'cc25d52b8b83f3ad2f1c63193d96eb5d',true,false),
 ('public.reserve_transcription_job(uuid,uuid,bigint,uuid,text)',true,'26628a45702399bb850fd28e3e090ce0',false,true),
 ('public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)',true,'ef5ab49e43316e8869b7782753ef4147',false,true),
 ('public.claim_transcription_job(uuid,uuid,text)',true,'8b21b0c3223dadd12066cdf7eec7b885',false,true),
 ('public.retry_transcription_job(uuid,uuid,text)',true,'9b35b02fc16d81a13a3e96c26d20e818',false,true),
 ('public.complete_transcription_job(uuid,text,jsonb,jsonb)',true,'c555da0e4ece1b4d1a377478602d9ec6',false,true),
 ('public.fail_transcription_job(uuid,text,text)',true,'cd136fa34a58853a9ff4e628632cbce9',false,true),
 ('public.acquire_transcription_slot(uuid,text)',true,'1a7b1867b597ede019db4224c6a7a406',false,true),
 ('public.release_transcription_slot(uuid,text)',true,'45aebe8301b5a93bab38d52fcbb97926',false,true),
 ('public.set_transcription_progress(uuid,text,text,integer)',true,'d64d56aa171bffcd243fa492ec1929fb',false,true),
 ('public.cancel_transcription_job(uuid,uuid)',true,'fa01a5139969125dfed7290679adb245',false,true),
 ('public.reject_transcription_upload(uuid,uuid,text)',true,'3c3328bbf9561dd2784f0e0bd76af1e6',false,true),
 ('public.cleanup_expired_jobs(integer)',true,'c86b2028f4b684e8c32ee5c3a450decb',false,true),
 ('public.claim_pending_storage_cleanup(integer,integer)',true,'51105eea020cf8b7538587b63cb4cb0c',false,true),
 ('public.mark_storage_cleanup_succeeded(uuid,uuid)',true,'c7846fb7c7141c21202d5001044e439b',false,true),
 ('public.mark_storage_cleanup_failed(uuid,uuid,text)',true,'3a9fd6abfbdcf8c88995242aae762a9c',false,true),
 ('public.recover_stale_leases()',true,'c20218c07a4db42c6acae2cae30ef30f',false,true),
 ('project_private.guard_project_deletion()',true,'ce2fa8ad7ccd00a2289b1d4a7760ff00',false,false),
 ('project_private.guard_job_deletion()',true,'7c449239c1801ddfbc4cdd7a18db77c0',false,false),
 ('project_private.guard_account_deletion()',true,'e9d9cc970d735b08e7ee2960b23c8b16',false,false),
 ('public.create_owned_project(text)',false,'b10f016a60b8688e1e832be8bcb24492',true,false),
 ('public.rename_owned_project(uuid,integer,text)',false,'48700d970e5d816935da175e919dab90',true,false),
 ('public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',false,'cb42c3a2f5750a334b062e11b13f5bd1',true,false),
 ('public.duplicate_owned_project(uuid)',false,'d6dd2a156c8aee9b3bd23496418fac1d',true,false),
 ('public.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)',false,'e193e1df3db877dcd4d37bc989c7b270',true,false)
  ) expected(signature,definer,source_hash,authenticated_execute,service_execute) LOOP
    SELECT f.* INTO p FROM pg_catalog.pg_proc f WHERE f.oid=pg_catalog.to_regprocedure(e.signature);
    IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_F1_FINAL_FUNCTION_MISSING_DRIFT'; END IF;
    IF p.proowner<>'postgres'::regrole OR p.prosecdef IS DISTINCT FROM e.definer
      OR NOT coalesce(p.proconfig @> ARRAY['search_path=""']::text[],false)
      OR pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n'))<>e.source_hash
      OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') IS DISTINCT FROM e.authenticated_execute
      OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      OR (e.service_execute AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
      OR (p.pronamespace='project_private'::regnamespace AND pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
      OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
        WHERE a.privilege_type='EXECUTE' AND (
          (a.grantee<>'postgres'::regrole AND NOT(a.grantee='authenticated'::regrole AND e.authenticated_execute)
            AND NOT(a.grantee='service_role'::regrole AND p.pronamespace='public'::regnamespace))
          OR (a.grantee<>'postgres'::regrole AND a.is_grantable)))
    THEN RAISE EXCEPTION 'PROJECT_F1_FINAL_FUNCTION_DRIFT:%',e.signature; END IF;
  END LOOP;
END;
$final_functions$;
COMMIT;
NOTIFY pgrst, 'reload schema';
