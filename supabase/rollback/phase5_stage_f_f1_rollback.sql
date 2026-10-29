-- NOT TO BE RUN unless the F1 migration was applied and a smoke test failed.
-- MANUAL OWNER-ONLY ROLLBACK. Never place this file in supabase/migrations.
-- Quiesce requests/workers first. No SQL execution or hosted validation by the author.
-- Refuses live tombstones/unfinished deletion records: older read/save behavior
-- must not be reintroduced around pending deletion work. No data is erased.
-- Keeps all F1 columns, constraints, ledger rows and new functions intact.
BEGIN;
SET LOCAL lock_timeout = '5s';
-- Same gate as F1, acquired before table/row locks. No helper EXECUTE grant needed.
SELECT pg_catalog.pg_advisory_xact_lock(53715,1);
DO $requires_f1$
BEGIN
  IF pg_catalog.to_regclass('project_private.project_deletions') IS NULL
    OR (SELECT count(*) FROM pg_catalog.pg_attribute WHERE attrelid='public.projects'::regclass
      AND attname IN ('deletion_requested_at','deleted_at','purge_after') AND NOT attisdropped)<>3
    OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.projects'::regclass
      AND conname='projects_deletion_lifecycle_check' AND convalidated)
  THEN RAISE EXCEPTION 'F1_ROLLBACK_REQUIRES_APPLIED_FOUNDATION'; END IF;
END;
$requires_f1$;
LOCK TABLE public.profiles,public.projects,public.transcription_jobs,public.transcription_execution_slots,
  public.user_usage_daily,public.transcription_storage_capacity,public.transcription_reservation_config,
  public.transcription_execution_config,public.transcription_reservation_attempts,
  project_private.project_deletions IN SHARE ROW EXCLUSIVE MODE;
DO $rollback_preflight$
DECLARE e record; p record;
BEGIN
  IF EXISTS(SELECT 1 FROM public.projects WHERE deletion_requested_at IS NOT NULL OR deleted_at IS NOT NULL OR purge_after IS NOT NULL)
    OR EXISTS(SELECT 1 FROM project_private.project_deletions WHERE state<>'purged')
  THEN RAISE EXCEPTION 'F1_ROLLBACK_UNFINISHED_DELETION_REQUIRES_REVIEW'; END IF;
  FOR e IN SELECT * FROM (VALUES
 ('project_private.create_owned_project(text)','ee78cf382f43dcff9bd25ec950bfbb5f','6905b42f462e5be108cf2c91d999dab9','plpgsql',true),
 ('project_private.rename_owned_project(uuid,integer,text)','19f74caf9c24d7edb0f3d6341b59730a','151a95ac62e322e34d05f5505a7dffb0','plpgsql',true),
 ('project_private.duplicate_owned_project(uuid)','cf13ca3c31a485c19540aa21787ee711','a03ca240df75b09fcc40ef5b879e40c3','plpgsql',true),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)','8e0a4d67f00b0dfba698703a3d3dfa45','6769abc3053a8576e284f91915da73c9','plpgsql',true),
 ('project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)','7d514ae7f264f35efce32ef4010c4f4c','cc25d52b8b83f3ad2f1c63193d96eb5d','plpgsql',true),
 ('public.reserve_transcription_job(uuid,uuid,bigint,uuid,text)','d33efcc49494156e30d0a98ccfa8ce9a','26628a45702399bb850fd28e3e090ce0','plpgsql',false),
 ('public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)','94a6508fbaac556d1a96297dd56a3771','ef5ab49e43316e8869b7782753ef4147','plpgsql',false),
 ('public.claim_transcription_job(uuid,uuid,text)','c2e9af624864c7b1023beb28a769a7a2','8b21b0c3223dadd12066cdf7eec7b885','plpgsql',false),
 ('public.retry_transcription_job(uuid,uuid,text)','7a44efd5491e94cf9ea839475c511d96','9b35b02fc16d81a13a3e96c26d20e818','plpgsql',false),
 ('public.complete_transcription_job(uuid,text,jsonb,jsonb)','2fc22ca5aed760649a9f85909e482b0d','c555da0e4ece1b4d1a377478602d9ec6','plpgsql',false),
 ('public.fail_transcription_job(uuid,text,text)','c5cd232415a8708c9558a8d3f94a2673','cd136fa34a58853a9ff4e628632cbce9','plpgsql',false),
 ('public.acquire_transcription_slot(uuid,text)','06881ddd1e4c20a2bc82a5ee294caa44','1a7b1867b597ede019db4224c6a7a406','plpgsql',false),
 ('public.release_transcription_slot(uuid,text)','676a1b55bd93826005e83ff214a9df71','45aebe8301b5a93bab38d52fcbb97926','sql',false),
 ('public.set_transcription_progress(uuid,text,text,integer)','b630ec9af10d26acd29b5d78ec7ab499','d64d56aa171bffcd243fa492ec1929fb','plpgsql',false),
 ('public.cancel_transcription_job(uuid,uuid)','bcc325b5c665cc3cfe329c221e732e2c','fa01a5139969125dfed7290679adb245','plpgsql',false),
 ('public.reject_transcription_upload(uuid,uuid,text)','643f445e5e95c74e627b67179c174820','3c3328bbf9561dd2784f0e0bd76af1e6','plpgsql',false),
 ('public.cleanup_expired_jobs(integer)','58910f18fe441610d7f6691bcec979d3','c86b2028f4b684e8c32ee5c3a450decb','plpgsql',false),
 ('public.claim_pending_storage_cleanup(integer,integer)','63c28b1321235c5267634136823b40f0','51105eea020cf8b7538587b63cb4cb0c','sql',false),
 ('public.mark_storage_cleanup_succeeded(uuid,uuid)','9e70c69cb97835c3f3ac182f74a29f2f','c7846fb7c7141c21202d5001044e439b','plpgsql',false),
 ('public.mark_storage_cleanup_failed(uuid,uuid,text)','6d67bde9a5072b586fb6313a5eaf19ff','3a9fd6abfbdcf8c88995242aae762a9c','plpgsql',false),
 ('public.recover_stale_leases()','a244a31e382d10d45a3ff9b5530130ca','c20218c07a4db42c6acae2cae30ef30f','plpgsql',false)
  ) expected(signature,old_hash,f1_hash,old_language,authenticated_execute) LOOP
    SELECT f.* INTO p FROM pg_catalog.pg_proc f WHERE f.oid=pg_catalog.to_regprocedure(e.signature);
    IF NOT FOUND THEN RAISE EXCEPTION 'F1_ROLLBACK_FUNCTION_MISSING:%',e.signature; END IF;
    IF p.proowner<>'postgres'::regrole OR NOT p.prosecdef
      OR NOT coalesce(p.proconfig @> ARRAY['search_path=""']::text[],false)
      OR pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n')) NOT IN (e.old_hash,e.f1_hash)
      OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') IS DISTINCT FROM e.authenticated_execute
      OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      OR (p.pronamespace='project_private'::regnamespace AND pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
      OR (p.pronamespace='public'::regnamespace AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
      OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
        WHERE a.privilege_type='EXECUTE' AND (
          (a.grantee<>'postgres'::regrole AND NOT(a.grantee='authenticated'::regrole AND e.authenticated_execute)
           AND NOT(a.grantee='service_role'::regrole AND p.pronamespace='public'::regnamespace))
          OR (a.grantee<>'postgres'::regrole AND a.is_grantable)))
    THEN RAISE EXCEPTION 'F1_ROLLBACK_FUNCTION_DRIFT:%',e.signature; END IF;
  END LOOP;
END;
$rollback_preflight$;

DO $retained_endpoint_preflight$
DECLARE e record; p record;
BEGIN
  FOR e IN SELECT * FROM (VALUES
 ('project_private.delete_owned_project(uuid,integer)','a57720057cd9c04d4bfee7453a4c957a',true),
 ('public.delete_owned_project(uuid,integer)','5e5025241c0f1eb1a0c459fcb6ffc098',false),
 ('project_private.project_deletion_status(uuid)','5e5f9a933a263b2f415787fe9aa56fe9',true),
 ('public.project_deletion_status(uuid)','6061065cb3716945f97d5068be7c75fc',false),
 ('project_private.purge_deleted_projects(uuid[],timestamp with time zone,integer)','d475a8751deaa48069a71a4725bf2a6f',true),
 ('public.purge_deleted_projects(uuid[],timestamp with time zone,integer)','186c95cfa6991587100ddc6103b6b4d8',true),
 ('project_private.project_deletion_ops()','28a5eef3e56af61488586c682a282d4a',true),
 ('public.project_deletion_ops()','a901732f03b7c88ec297037a79fd053e',true)
  ) expected(signature,source_hash,definer) LOOP
    SELECT f.* INTO p FROM pg_catalog.pg_proc f WHERE f.oid=pg_catalog.to_regprocedure(e.signature);
    IF NOT FOUND THEN RAISE EXCEPTION 'F1_ROLLBACK_ENDPOINT_MISSING:%',e.signature; END IF;
    IF p.proowner<>'postgres'::regrole OR p.prosecdef IS DISTINCT FROM e.definer
      OR NOT coalesce(p.proconfig @> ARRAY['search_path=""']::text[],false)
      OR pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n'))<>e.source_hash
    THEN RAISE EXCEPTION 'F1_ROLLBACK_ENDPOINT_DRIFT:%',e.signature; END IF;
  END LOOP;
END;
$retained_endpoint_preflight$;

-- Exact pre-F1 definition: supabase/migrations/20261027113758_phase5_stage_c_project_mutations.sql:53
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

-- Exact pre-F1 definition: supabase/migrations/20261027113758_phase5_stage_c_project_mutations.sql:73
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

-- Exact pre-F1 definition: supabase/migrations/20261028100000_phase5_stage_d_project_duplicate.sql:55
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

-- Exact pre-F1 definition: supabase/migrations/20261028100001_phase5_stage_e_source_identity.sql:180
CREATE OR REPLACE FUNCTION project_private.save_owned_project(
  p_project_id uuid, p_expected_revision integer, p_document jsonb,
  p_document_schema_version integer, p_title text, p_source_metadata jsonb)
RETURNS TABLE(revision integer, updated_at timestamptz, changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $legacy$
DECLARE owner_uid uuid := auth.uid(); existing record; retained_identity jsonb;
BEGIN
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  SELECT p.source_metadata,p.source_fingerprint INTO existing FROM public.projects AS p
    WHERE p.id=p_project_id AND p.owner_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  retained_identity := existing.source_fingerprint;
  IF existing.source_metadata IS DISTINCT FROM p_source_metadata THEN retained_identity := NULL; END IF;
  RETURN QUERY SELECT * FROM project_private.save_owned_project_v2(
    p_project_id,p_expected_revision,p_document,p_document_schema_version,p_title,p_source_metadata,retained_identity);
END;
$legacy$;

-- Exact pre-F1 definition: supabase/migrations/20261028100001_phase5_stage_e_source_identity.sql:57
CREATE OR REPLACE FUNCTION project_private.save_owned_project_v2(
  p_project_id uuid, p_expected_revision integer, p_document jsonb,
  p_document_schema_version integer, p_title text, p_source_metadata jsonb, p_source_fingerprint jsonb)
RETURNS TABLE(revision integer, updated_at timestamptz, changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $save_v2$
DECLARE owner_uid uuid := auth.uid(); existing record; normalized text;
  document_keys text[] := ARRAY['version','cues','globalStyle','position','highlight','wordTiming','transition','wordGrouping','safeZone','selectedCueId','timelineZoom'];
  field_name text; max_value numeric;
BEGIN
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  SELECT p.version,p.updated_at,p.caption_document,p.document_schema_version,p.title,p.source_metadata,p.source_fingerprint
    INTO existing FROM public.projects AS p
    WHERE p.id=p_project_id AND p.owner_id = auth.uid() FOR UPDATE;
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
    WHERE p.id=p_project_id AND p.owner_id = auth.uid()
    RETURNING p.version,p.updated_at,true;
END;
$save_v2$;

-- Exact pre-F1 definition: supabase/migrations/20261015074848_phase2_step7_executor_lifecycle.sql:86
create or replace function public.reserve_transcription_job(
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
set search_path = ''
as $$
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
begin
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
  where p.id = p_project_id and p.owner_id = p_user_id for update;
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

-- Exact pre-F1 definition: supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:41
create or replace function public.reserve_transcription_media(
  p_user_id uuid, p_project_id uuid, p_expected_audio_bytes bigint,
  p_idempotency_key uuid, p_model text, p_source_bytes bigint,
  p_source_type text, p_duration_seconds double precision
) returns table (
  outcome_code text, reserved_job_id uuid, reserved_project_id uuid,
  reserved_audio_path text, reserved_expected_audio_bytes bigint,
  reserved_status text, reserved_upload_deadline_at timestamptz,
  reserved_expires_at timestamptz, replayed boolean
) language plpgsql security definer set search_path = '' as $$
declare r record; j public.transcription_jobs%rowtype;
begin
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

-- Exact pre-F1 definition: supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:185
create or replace function public.claim_transcription_job(
  p_user_id uuid, p_job_id uuid, p_lease_owner text
)
returns table (
  outcome_code text, claimed_audio_path text, claimed_project_id uuid,
  claimed_expected_audio_bytes bigint, claimed_actual_audio_bytes bigint,
  claimed_model text, claimed_attempt_count integer, claimed_lease_expiry timestamptz,
  persisted_result jsonb, persisted_metadata jsonb,
  persisted_cleanup_pending boolean
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_audio_ceiling bigint;
  v_object_size bigint;
  v_object_mime text;
begin
  if p_user_id is null or p_job_id is null or coalesce(btrim(p_lease_owner), '') = '' then
    outcome_code := 'INVALID_REQUEST'; return next; return;
  end if;
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id and tj.owner_id = p_user_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
  perform 1 from public.projects as p
  where p.id = v_job.project_id and p.owner_id = p_user_id;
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

-- Exact pre-F1 definition: supabase/migrations/20261015074848_phase2_step7_executor_lifecycle.sql:351
create or replace function public.retry_transcription_job(
  p_user_id uuid, p_job_id uuid, p_lease_owner text
)
returns table (
  outcome_code text, claimed_audio_path text, claimed_project_id uuid,
  claimed_expected_audio_bytes bigint, claimed_actual_audio_bytes bigint,
  claimed_model text, claimed_attempt_count integer, claimed_lease_expiry timestamptz
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_audio_ceiling bigint;
  v_object_size bigint;
  v_object_mime text;
begin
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
  where p.id = v_job.project_id and p.owner_id = p_user_id;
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

-- Exact pre-F1 definition: supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:260
create or replace function public.complete_transcription_job(
  p_job_id uuid, p_lease_owner text, p_result_document jsonb, p_result_metadata jsonb
)
returns table (
  outcome_code text, cleanup_audio_path text, cleanup_token uuid,
  stored_result jsonb, stored_metadata jsonb
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_token uuid := gen_random_uuid();
begin
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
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

-- Exact pre-F1 definition: supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:323
create or replace function public.fail_transcription_job(
  p_job_id uuid, p_lease_owner text, p_error_code text
)
returns table (
  outcome_code text, cleanup_audio_path text, cleanup_token uuid,
  retry_until timestamptz
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_job public.transcription_jobs%rowtype;
  v_config public.transcription_reservation_config%rowtype;
  v_retry_until timestamptz;
  v_token uuid;
  v_error text;
begin
  select tj.* into v_job from public.transcription_jobs as tj
  where tj.id = p_job_id for update;
  if not found then outcome_code := 'JOB_NOT_FOUND'; return next; return; end if;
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

-- Exact pre-F1 definition: supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:78
create or replace function public.acquire_transcription_slot(p_job_id uuid,p_lease_owner text)
returns text language plpgsql security definer set search_path = '' as $$
declare j public.transcription_jobs%rowtype; cap integer;
begin
  -- Every taker locks this singleton before counting: no double-take of last slot.
  select concurrency_limit into strict cap from public.transcription_execution_config where singleton for update;
  select * into j from public.transcription_jobs where id=p_job_id for update;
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

-- Exact pre-F1 definition: supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:99
create or replace function public.release_transcription_slot(p_job_id uuid,p_lease_owner text)
returns void language sql security definer set search_path = '' as $$
  delete from public.transcription_execution_slots where job_id=p_job_id and lease_owner=p_lease_owner;
$$;

-- Exact pre-F1 definition: supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:103
create or replace function public.set_transcription_progress(p_job_id uuid,p_lease_owner text,p_phase text,p_attempt integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_phase not in ('running','retrying') or p_attempt not between 1 and 4 then return false; end if;
  update public.transcription_jobs set execution_phase=p_phase,provider_attempt=p_attempt,updated_at=clock_timestamp()
  where id=p_job_id and status='processing' and lease_owner=p_lease_owner and lease_expiry > clock_timestamp();
  return found;
end $$;

-- Exact pre-F1 definition: supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:112
create or replace function public.cancel_transcription_job(p_user_id uuid,p_job_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare j public.transcription_jobs%rowtype; t timestamptz := clock_timestamp();
begin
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

-- Exact pre-F1 definition: supabase/migrations/20261026070409_phase4_stage_a_hardening.sql:151
create or replace function public.reject_transcription_upload(p_user_id uuid,p_job_id uuid,p_error_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare j public.transcription_jobs%rowtype;
begin
  perform 1 from public.profiles where id=p_user_id for update;
  select * into j from public.transcription_jobs where id=p_job_id and owner_id=p_user_id for update;
  if not found or j.status not in ('reserved','uploading','queued') then return; end if;
  perform public.cancel_transcription_job(p_user_id,p_job_id);
  update public.transcription_jobs set status='failed',error_code=case when p_error_code in
    ('AUDIO_TYPE_INVALID','AUDIO_SIZE_INVALID','AUDIO_TOO_LARGE','MEDIA_MISMATCH') then p_error_code else 'AUDIO_INVALID' end
  where id=p_job_id;
end $$;

-- Exact pre-F1 definition: supabase/migrations/20261015064700_phase2_step6_atomic_reservation.sql:553
create or replace function public.cleanup_expired_jobs(p_batch_size integer default 50)
returns table (
  cleaned_job_id uuid,
  audio_path_to_delete text,
  previous_status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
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

-- Exact pre-F1 definition: supabase/migrations/20261014082501_make_storage_cleanup_retryable.sql:131
create or replace function public.claim_pending_storage_cleanup(
  p_batch_size integer default 50,
  p_claim_seconds integer default 300
)
returns table (
  cleanup_job_id uuid,
  audio_path_to_delete text,
  claim_token uuid,
  cleanup_attempt_count integer
)
language sql
security definer
set search_path = ''
as $$
  with candidates as materialized (
    select tj.id
    from public.transcription_jobs as tj
    where tj.cleanup_pending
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
$$;

-- Exact pre-F1 definition: supabase/migrations/20261015064700_phase2_step6_atomic_reservation.sql:615
create or replace function public.mark_storage_cleanup_succeeded(
  p_job_id uuid,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reserved_bytes bigint;
  v_already_released boolean;
begin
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

-- Exact pre-F1 definition: supabase/migrations/20261014082501_make_storage_cleanup_retryable.sql:203
create or replace function public.mark_storage_cleanup_failed(
  p_job_id uuid,
  p_claim_token uuid,
  p_error_code text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_error_code text;
  v_updated boolean := false;
begin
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

-- Exact pre-F1 definition: supabase/migrations/20261015074848_phase2_step7_executor_lifecycle.sql:555
create or replace function public.recover_stale_leases()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_recovered_count integer := 0;
  v_now timestamptz := clock_timestamp();
  v_config public.transcription_reservation_config%rowtype;
  v_retry_until timestamptz;
  r record;
begin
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

DROP TRIGGER IF EXISTS phase5f_statement_gate ON public.profiles;
DROP TRIGGER IF EXISTS phase5f_statement_gate ON public.projects;
DROP TRIGGER IF EXISTS phase5f_statement_gate ON public.transcription_jobs;
DROP TRIGGER IF EXISTS phase5f_statement_gate ON public.transcription_execution_slots;
DROP TRIGGER IF EXISTS phase5f_statement_gate ON public.user_usage_daily;
DROP TRIGGER IF EXISTS phase5f_statement_gate ON public.transcription_storage_capacity;
DROP TRIGGER IF EXISTS phase5f_statement_gate ON public.transcription_reservation_config;
DROP TRIGGER IF EXISTS phase5f_statement_gate ON public.transcription_execution_config;
DROP TRIGGER IF EXISTS phase5f_statement_gate ON public.transcription_reservation_attempts;
DROP TRIGGER IF EXISTS phase5f_project_guard ON public.projects;
DROP TRIGGER IF EXISTS phase5f_job_guard ON public.transcription_jobs;
DROP TRIGGER IF EXISTS phase5f_account_guard ON public.profiles;

-- Restore the exact pre-F1 owner SELECT predicates; do not change policies/grants elsewhere.
ALTER POLICY "Users can view their own projects" ON public.projects
  USING ((select auth.uid()) = owner_id);
ALTER POLICY "Users can view their own transcription jobs" ON public.transcription_jobs
  USING ((select auth.uid()) = owner_id);
-- Remove only F1's read-policy expression markers. Ledger/constraint markers stay intact.
COMMENT ON POLICY "Users can view their own projects" ON public.projects IS NULL;
COMMENT ON POLICY "Users can view their own transcription jobs" ON public.transcription_jobs IS NULL;

REVOKE ALL ON FUNCTION project_private.delete_owned_project(uuid,integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.delete_owned_project(uuid,integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION project_private.project_deletion_status(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_status(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION project_private.purge_deleted_projects(uuid[],timestamp with time zone,integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.purge_deleted_projects(uuid[],timestamp with time zone,integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION project_private.project_deletion_ops() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_ops() FROM PUBLIC, anon, authenticated, service_role;

-- Any failure rolls back all restoration/ACL/trigger/policy changes in this transaction.
DO $verify_restored$
DECLARE e record; p record; q text;
BEGIN
  FOR e IN SELECT * FROM (VALUES
 ('project_private.create_owned_project(text)','ee78cf382f43dcff9bd25ec950bfbb5f','plpgsql',true),
 ('project_private.rename_owned_project(uuid,integer,text)','19f74caf9c24d7edb0f3d6341b59730a','plpgsql',true),
 ('project_private.duplicate_owned_project(uuid)','cf13ca3c31a485c19540aa21787ee711','plpgsql',true),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)','8e0a4d67f00b0dfba698703a3d3dfa45','plpgsql',true),
 ('project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)','7d514ae7f264f35efce32ef4010c4f4c','plpgsql',true),
 ('public.reserve_transcription_job(uuid,uuid,bigint,uuid,text)','d33efcc49494156e30d0a98ccfa8ce9a','plpgsql',false),
 ('public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)','94a6508fbaac556d1a96297dd56a3771','plpgsql',false),
 ('public.claim_transcription_job(uuid,uuid,text)','c2e9af624864c7b1023beb28a769a7a2','plpgsql',false),
 ('public.retry_transcription_job(uuid,uuid,text)','7a44efd5491e94cf9ea839475c511d96','plpgsql',false),
 ('public.complete_transcription_job(uuid,text,jsonb,jsonb)','2fc22ca5aed760649a9f85909e482b0d','plpgsql',false),
 ('public.fail_transcription_job(uuid,text,text)','c5cd232415a8708c9558a8d3f94a2673','plpgsql',false),
 ('public.acquire_transcription_slot(uuid,text)','06881ddd1e4c20a2bc82a5ee294caa44','plpgsql',false),
 ('public.release_transcription_slot(uuid,text)','676a1b55bd93826005e83ff214a9df71','sql',false),
 ('public.set_transcription_progress(uuid,text,text,integer)','b630ec9af10d26acd29b5d78ec7ab499','plpgsql',false),
 ('public.cancel_transcription_job(uuid,uuid)','bcc325b5c665cc3cfe329c221e732e2c','plpgsql',false),
 ('public.reject_transcription_upload(uuid,uuid,text)','643f445e5e95c74e627b67179c174820','plpgsql',false),
 ('public.cleanup_expired_jobs(integer)','58910f18fe441610d7f6691bcec979d3','plpgsql',false),
 ('public.claim_pending_storage_cleanup(integer,integer)','63c28b1321235c5267634136823b40f0','sql',false),
 ('public.mark_storage_cleanup_succeeded(uuid,uuid)','9e70c69cb97835c3f3ac182f74a29f2f','plpgsql',false),
 ('public.mark_storage_cleanup_failed(uuid,uuid,text)','6d67bde9a5072b586fb6313a5eaf19ff','plpgsql',false),
 ('public.recover_stale_leases()','a244a31e382d10d45a3ff9b5530130ca','plpgsql',false)
  ) expected(signature,old_hash,old_language,authenticated_execute) LOOP
    SELECT f.*,l.lanname INTO p FROM pg_catalog.pg_proc f JOIN pg_catalog.pg_language l ON l.oid=f.prolang WHERE f.oid=pg_catalog.to_regprocedure(e.signature);
    IF NOT FOUND THEN RAISE EXCEPTION 'F1_ROLLBACK_RESTORED_FUNCTION_MISSING:%',e.signature; END IF;
    IF pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n'))<>e.old_hash
      OR p.lanname<>e.old_language OR p.proowner<>'postgres'::regrole OR NOT p.prosecdef
      OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
      OR pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') IS DISTINCT FROM e.authenticated_execute
      OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      OR (p.pronamespace='project_private'::regnamespace AND pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
      OR (p.pronamespace='public'::regnamespace AND NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
      OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.privilege_type='EXECUTE'
        AND ((a.grantee<>'postgres'::regrole AND NOT(a.grantee='authenticated'::regrole AND e.authenticated_execute)
          AND NOT(a.grantee='service_role'::regrole AND p.pronamespace='public'::regnamespace))
          OR (a.grantee<>'postgres'::regrole AND a.is_grantable)))
    THEN RAISE EXCEPTION 'F1_ROLLBACK_RESTORED_FUNCTION_DRIFT:%',e.signature; END IF;
  END LOOP;
  FOR e IN SELECT * FROM (VALUES
 ('project_private.delete_owned_project(uuid,integer)'),
 ('public.delete_owned_project(uuid,integer)'),
 ('project_private.project_deletion_status(uuid)'),
 ('public.project_deletion_status(uuid)'),
 ('project_private.purge_deleted_projects(uuid[],timestamp with time zone,integer)'),
 ('public.purge_deleted_projects(uuid[],timestamp with time zone,integer)'),
 ('project_private.project_deletion_ops()'),
 ('public.project_deletion_ops()')
  ) expected(signature) LOOP
    SELECT f.* INTO p FROM pg_catalog.pg_proc f WHERE f.oid=pg_catalog.to_regprocedure(e.signature);
    IF NOT FOUND THEN RAISE EXCEPTION 'F1_ROLLBACK_DISABLED_ENDPOINT_MISSING'; END IF;
    IF pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
      OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
        WHERE a.privilege_type='EXECUTE' AND a.grantee<>'postgres'::regrole)
    THEN RAISE EXCEPTION 'F1_ROLLBACK_ENDPOINT_STILL_CALLABLE:%',e.signature; END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND NOT t.tgisinternal AND pg_catalog.left(t.tgname,8)='phase5f_')
  THEN RAISE EXCEPTION 'F1_ROLLBACK_TRIGGER_REMAINS'; END IF;
  FOR e IN SELECT * FROM (VALUES ('public.projects','Users can view their own projects'),('public.transcription_jobs','Users can view their own transcription jobs')) expected(relation_name,policy_name) LOOP
    SELECT r.* INTO p FROM pg_catalog.pg_policy r WHERE r.polrelid=pg_catalog.to_regclass(e.relation_name) AND r.polname=e.policy_name;
    IF NOT FOUND THEN RAISE EXCEPTION 'F1_ROLLBACK_POLICY_MISSING'; END IF;
    q:=pg_catalog.replace(pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.pg_get_expr(p.polqual,p.polrelid)),'[[:space:]()]','','g'),'asuid','');
    IF p.polcmd<>'r' OR NOT p.polpermissive OR p.polroles<>ARRAY['authenticated'::regrole::oid] OR q IS DISTINCT FROM 'selectauth.uid=owner_id'
    THEN RAISE EXCEPTION 'F1_ROLLBACK_POLICY_DRIFT'; END IF;
  END LOOP;
END;
$verify_restored$;
COMMIT;
NOTIFY pgrst, 'reload schema';
