-- Plan 2, phase 0: let projects be saved and duplicated as caption document v18.
-- v17 behaviour is unchanged. v18 = the v17 keys plus optional layers, grade,
-- smartStyle, loopAnimation, exitAnimation. Replaces two function bodies only:
-- no table, data, grant or policy changes.
-- Rollback: supabase/rollback/plan2_document_v18_rollback.sql
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $guard$
BEGIN
  IF (SELECT pg_catalog.md5(prosrc) FROM pg_catalog.pg_proc WHERE oid='project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)'::pg_catalog.regprocedure) <> '187c0ca6bbf764050cea6780c2a57900'
    OR (SELECT pg_catalog.md5(prosrc) FROM pg_catalog.pg_proc WHERE oid='project_private.duplicate_owned_project(uuid)'::pg_catalog.regprocedure) <> 'c5ae85818b07fd588b210f60a1f68faa'
  THEN RAISE EXCEPTION 'plan2_document_v18: deployed function bodies differ from the expected ones; nothing was changed'; END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION project_private.save_owned_project_v2(p_project_id uuid, p_expected_revision integer, p_document jsonb, p_document_schema_version integer, p_title text, p_source_metadata jsonb, p_source_fingerprint jsonb)
 RETURNS TABLE(revision integer, updated_at timestamp with time zone, changed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
DECLARE owner_uid uuid := auth.uid(); existing record; normalized text;
  document_keys text[] := ARRAY['version','cues','globalStyle','position','highlight','wordTiming','transition','wordGrouping','safeZone','selectedCueId','timelineZoom'];
  v18_keys text[] := ARRAY['layers','grade','smartStyle','loopAnimation','exitAnimation'];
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
  IF COALESCE(p_document_schema_version NOT IN (17,18), true)
    OR pg_catalog.jsonb_typeof(p_document) IS DISTINCT FROM 'object'
    OR (p_document->'version') IS DISTINCT FROM pg_catalog.to_jsonb(p_document_schema_version)
    THEN RAISE EXCEPTION 'PROJECT_DOCUMENT_INVALID'; END IF;
  IF pg_catalog.octet_length(pg_catalog.convert_to(p_document::text,'UTF8')) > 2097152
    THEN RAISE EXCEPTION 'PROJECT_DOCUMENT_TOO_LARGE'; END IF;
  IF NOT (p_document ?& document_keys) OR (p_document - (document_keys || CASE WHEN p_document_schema_version = 18 THEN v18_keys ELSE ARRAY[]::text[] END)) <> '{}'::jsonb
    OR (p_document ? 'layers' AND pg_catalog.jsonb_typeof(p_document->'layers') IS DISTINCT FROM 'array')
    OR (p_document ? 'grade' AND pg_catalog.jsonb_typeof(p_document->'grade') IS DISTINCT FROM 'object')
    OR (p_document ? 'smartStyle' AND pg_catalog.jsonb_typeof(p_document->'smartStyle') IS DISTINCT FROM 'object')
    OR (p_document ? 'loopAnimation' AND pg_catalog.jsonb_typeof(p_document->'loopAnimation') IS DISTINCT FROM 'object')
    OR (p_document ? 'exitAnimation' AND pg_catalog.jsonb_typeof(p_document->'exitAnimation') IS DISTINCT FROM 'object')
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
$function$;

CREATE OR REPLACE FUNCTION project_private.duplicate_owned_project(p_project_id uuid)
 RETURNS TABLE(id uuid, title text, updated_at timestamp with time zone, version integer, status text, source_metadata jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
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
    OR (source_row.document_schema_version IN (17,18) AND pg_catalog.jsonb_typeof(source_row.caption_document)='object'
      AND source_row.caption_document->'version'=pg_catalog.to_jsonb(source_row.document_schema_version)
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
$function$;

COMMIT;
