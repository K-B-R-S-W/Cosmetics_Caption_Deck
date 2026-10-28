-- Stage 5E Part 2A; NOT APPLIED to any hosted project. Local-stub validation is separate.
-- Hash all eight existing RPC bodies: replace only the private legacy save;
-- preserve create/rename/Duplicate/public legacy wrapper. Known new hashes permit reruns.
-- Owner-only load remains the session DAL id+owner query, now selecting source_fingerprint.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.projects IN SHARE ROW EXCLUSIVE MODE;
DO $preflight$
BEGIN
  IF EXISTS (SELECT 1 FROM (VALUES
 ('project_private.create_owned_project(text)',true,ARRAY['ee78cf382f43dcff9bd25ec950bfbb5f']::text[],true),
 ('project_private.rename_owned_project(uuid,integer,text)',true,ARRAY['19f74caf9c24d7edb0f3d6341b59730a']::text[],true),
 ('public.create_owned_project(text)',false,ARRAY['b10f016a60b8688e1e832be8bcb24492']::text[],true),
 ('public.rename_owned_project(uuid,integer,text)',false,ARRAY['48700d970e5d816935da175e919dab90']::text[],true),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',true,ARRAY['7bf79ff229e3459140eba5ce1fe12205','8e0a4d67f00b0dfba698703a3d3dfa45']::text[],true),
 ('public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',false,ARRAY['cb42c3a2f5750a334b062e11b13f5bd1']::text[],true),
 ('project_private.duplicate_owned_project(uuid)',true,ARRAY['cf13ca3c31a485c19540aa21787ee711']::text[],true),
 ('public.duplicate_owned_project(uuid)',false,ARRAY['d6dd2a156c8aee9b3bd23496418fac1d']::text[],true),
 ('project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)',true,ARRAY['7d514ae7f264f35efce32ef4010c4f4c']::text[],false),
 ('public.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)',false,ARRAY['e193e1df3db877dcd4d37bc989c7b270']::text[],false)
  ) e(signature,definer,source_hashes,required)
  LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature)
  WHERE (e.required AND p.oid IS NULL) OR (p.oid IS NOT NULL AND (
    p.prosecdef IS DISTINCT FROM e.definer OR p.proowner <> 'postgres'::regrole
    OR NOT COALESCE(p.proconfig @> ARRAY['search_path=""']::text[],false)
    OR pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n')) <> ALL(e.source_hashes)
    OR NOT pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
    OR pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
    OR EXISTS (SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
      WHERE a.privilege_type='EXECUTE' AND a.grantee NOT IN ('postgres'::regrole,'authenticated'::regrole)
      AND NOT (a.grantee='service_role'::regrole AND p.pronamespace='public'::regnamespace))
  ))) THEN RAISE EXCEPTION 'PROJECT_EXISTING_FUNCTION_DRIFT'; END IF;
  IF NOT pg_catalog.has_schema_privilege('authenticated','project_private','USAGE') THEN RAISE EXCEPTION 'PROJECT_PRIVATE_USAGE_DRIFT'; END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='project_private' AND p.oid::regprocedure::text NOT IN (
      'project_private.create_owned_project(text)', 'project_private.rename_owned_project(uuid,integer,text)',
      'project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)', 'project_private.duplicate_owned_project(uuid)',
      'project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)')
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
END;
$preflight$;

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
CREATE OR REPLACE FUNCTION public.save_owned_project_v2(
  p_project_id uuid, p_expected_revision integer, p_document jsonb,
  p_document_schema_version integer, p_title text, p_source_metadata jsonb, p_source_fingerprint jsonb)
RETURNS TABLE(revision integer, updated_at timestamptz, changed boolean)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $wrapper_v2$
  SELECT * FROM project_private.save_owned_project_v2(p_project_id,p_expected_revision,p_document,p_document_schema_version,p_title,p_source_metadata,p_source_fingerprint);
$wrapper_v2$;
-- Compatibility: old tabs never retain identity after changing the source summary.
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
ALTER FUNCTION project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb) TO authenticated;
ALTER FUNCTION public.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb) TO authenticated;
ALTER FUNCTION project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb) TO authenticated;
COMMIT;
NOTIFY pgrst, 'reload schema';
