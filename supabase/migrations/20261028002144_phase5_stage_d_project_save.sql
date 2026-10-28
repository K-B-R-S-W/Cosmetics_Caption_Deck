-- Phase 5D Part 2A. Authored offline; NOT APPLIED. Semantic decoding lives
-- in Next and on every load; direct RPC calls receive coarse SQL checks only.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $preflight$
DECLARE unexpected_count bigint;
BEGIN
  SELECT pg_catalog.count(*) INTO unexpected_count
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='project_private'
    AND p.oid::regprocedure::text NOT IN (
      'project_private.create_owned_project(text)',
      'project_private.rename_owned_project(uuid,integer,text)',
      'project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)')
    AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE');
  IF unexpected_count > 0 THEN RAISE EXCEPTION 'PROJECT_PRIVATE_EXECUTE_DRIFT_COUNT:%', unexpected_count; END IF;
  SELECT pg_catalog.count(*) INTO unexpected_count
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='project_private' AND c.relkind IN ('r','p') AND (
    pg_catalog.has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'));
  IF unexpected_count > 0 THEN RAISE EXCEPTION 'PROJECT_PRIVATE_TABLE_GRANT_DRIFT_COUNT:%', unexpected_count; END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION project_private.save_owned_project(
  p_project_id uuid, p_expected_revision integer, p_document jsonb,
  p_document_schema_version integer, p_title text, p_source_metadata jsonb)
RETURNS TABLE(revision integer, updated_at timestamptz, changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $save$
DECLARE owner_uid uuid := auth.uid(); existing record; normalized text;
  document_keys text[] := ARRAY['version','cues','globalStyle','position','highlight','wordTiming','transition','wordGrouping','safeZone','selectedCueId','timelineZoom'];
  field_name text; max_value numeric;
BEGIN
  IF owner_uid IS NULL THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  SELECT p.version,p.updated_at,p.caption_document,p.document_schema_version,p.title,p.source_metadata
    INTO existing FROM public.projects AS p
    WHERE p.id=p_project_id AND p.owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROJECT_NOT_FOUND'; END IF;
  -- Ownership precedes revision and all payload diagnostics.
  IF p_expected_revision IS NULL OR p_expected_revision < 1 THEN RAISE EXCEPTION 'PROJECT_VALIDATION'; END IF;
  IF existing.version <> p_expected_revision THEN RAISE EXCEPTION 'PROJECT_REVISION_CONFLICT'; END IF;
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
    AND existing.title = normalized AND existing.source_metadata = p_source_metadata THEN
    RETURN QUERY SELECT existing.version::integer,existing.updated_at::timestamptz,false;
    RETURN;
  END IF;
  IF existing.version = 2147483647 THEN RAISE EXCEPTION 'PROJECT_REVISION_OVERFLOW'; END IF;
  RETURN QUERY UPDATE public.projects AS p
    SET caption_document=p_document,document_schema_version=p_document_schema_version,
      title=normalized,source_metadata=p_source_metadata,version=p.version+1
    WHERE p.id=p_project_id AND p.owner_id = auth.uid()
    RETURNING p.version,p.updated_at,true;
END;
$save$;
CREATE OR REPLACE FUNCTION public.save_owned_project(
  p_project_id uuid, p_expected_revision integer, p_document jsonb,
  p_document_schema_version integer, p_title text, p_source_metadata jsonb)
RETURNS TABLE(revision integer, updated_at timestamptz, changed boolean)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $wrapper$
  SELECT * FROM project_private.save_owned_project(p_project_id,p_expected_revision,p_document,p_document_schema_version,p_title,p_source_metadata);
$wrapper$;
ALTER FUNCTION project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb) OWNER TO postgres;
ALTER FUNCTION public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb) TO authenticated;
COMMIT;
NOTIFY pgrst, 'reload schema';
