-- SELECT-only catalog/data-count report. NOT RUN by the implementation agent.
-- Works before/after the additive migration: optional project fields are read
-- through to_jsonb and missing fields use the proposed legacy-safe defaults.
WITH target_names(name) AS (VALUES
  ('profiles'),
  ('projects'),
  ('caption_presets'),
  ('transcription_jobs'),
  ('user_usage_daily'),
  ('cleanup_run_history'),
  ('transcription_reservation_config'),
  ('transcription_storage_capacity'),
  ('transcription_reservation_attempts'),
  ('transcription_execution_config'),
  ('transcription_execution_slots')
), targets AS (
  SELECT c.*,n.nspname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  JOIN target_names t ON c.relname=t.name WHERE n.nspname='public' AND c.relkind='r'
), roles(role_name) AS (VALUES ('anon'),('authenticated'),('service_role')),
project_scan AS (
  SELECT p.version,p.caption_document,p.source_metadata,
    nullif(to_jsonb(p)->'source_fingerprint','null'::jsonb) AS source_fingerprint,
    (to_jsonb(p)->>'document_schema_version')::integer AS document_schema_version,
    coalesce(to_jsonb(p)->>'status','draft') AS status
  FROM public.projects p
), sections AS (
  SELECT 'tables_rls' AS section,jsonb_agg(jsonb_build_object('table',t.name,'present',c.oid IS NOT NULL,
    'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'owner',pg_catalog.pg_get_userbyid(c.relowner)) ORDER BY t.name) AS result
  FROM target_names t LEFT JOIN targets c ON c.relname=t.name
  UNION ALL
  SELECT 'policies',jsonb_agg(to_jsonb(p) ORDER BY p.tablename,p.policyname)
    FROM pg_catalog.pg_policies p WHERE p.schemaname='public' AND p.tablename IN (SELECT name FROM target_names)
  UNION ALL
  SELECT 'table_acls',jsonb_agg(jsonb_build_object('table',c.relname,'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,
    'privilege',a.privilege_type,'grantable',a.is_grantable))
    FROM targets c CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
  UNION ALL
  SELECT 'column_acls',jsonb_agg(jsonb_build_object('table',c.relname,'column',att.attname,
    'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,'privilege',a.privilege_type,'grantable',a.is_grantable))
    FROM targets c JOIN pg_catalog.pg_attribute att ON att.attrelid=c.oid AND att.attnum>0 AND NOT att.attisdropped
    CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
  UNION ALL
  SELECT 'effective_table_privileges',jsonb_agg(jsonb_build_object('table',c.relname,'role',r.role_name,
    'select',has_table_privilege(r.role_name,c.oid,'SELECT'),'insert',has_table_privilege(r.role_name,c.oid,'INSERT'),
    'update',has_table_privilege(r.role_name,c.oid,'UPDATE'),'delete',has_table_privilege(r.role_name,c.oid,'DELETE'),
    'truncate',has_table_privilege(r.role_name,c.oid,'TRUNCATE'),'references',has_table_privilege(r.role_name,c.oid,'REFERENCES'),
    'trigger',has_table_privilege(r.role_name,c.oid,'TRIGGER')))
    FROM targets c CROSS JOIN roles r
  UNION ALL
  SELECT 'effective_column_privileges',jsonb_agg(jsonb_build_object('table',c.relname,'column',a.attname,'role',r.role_name,
    'select',has_column_privilege(r.role_name,c.oid,a.attnum,'SELECT'),'insert',has_column_privilege(r.role_name,c.oid,a.attnum,'INSERT'),
    'update',has_column_privilege(r.role_name,c.oid,a.attnum,'UPDATE'),'references',has_column_privilege(r.role_name,c.oid,a.attnum,'REFERENCES')))
    FROM targets c JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped CROSS JOIN roles r
  UNION ALL
  SELECT 'sequence_acls',jsonb_agg(jsonb_build_object('sequence',c.oid::regclass::text,
    'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,'privilege',a.privilege_type,'grantable',a.is_grantable))
    FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('S',c.relowner))) a
    WHERE c.oid=pg_get_serial_sequence('public.transcription_reservation_attempts','id')::regclass
  UNION ALL
  SELECT 'effective_sequence_privileges',jsonb_agg(jsonb_build_object('role',r.role_name,
    'usage',has_sequence_privilege(r.role_name,pg_get_serial_sequence('public.transcription_reservation_attempts','id'),'USAGE'),
    'select',has_sequence_privilege(r.role_name,pg_get_serial_sequence('public.transcription_reservation_attempts','id'),'SELECT'),
    'update',has_sequence_privilege(r.role_name,pg_get_serial_sequence('public.transcription_reservation_attempts','id'),'UPDATE'))) FROM roles r
  UNION ALL
  SELECT 'fk_index_coverage',jsonb_agg(jsonb_build_object('table',t.relname,'fk',c.conname,'columns',c.conkey,
    'covered',EXISTS (SELECT 1 FROM pg_catalog.pg_index i WHERE i.indrelid=c.conrelid AND i.indisvalid
      AND i.indpred IS NULL AND ARRAY(SELECT k FROM unnest(i.indkey::smallint[]) WITH ORDINALITY u(k,ord)
        WHERE ord<=cardinality(c.conkey) ORDER BY ord)=c.conkey)))
    FROM pg_catalog.pg_constraint c JOIN targets t ON t.oid=c.conrelid WHERE c.contype='f'
  UNION ALL
  SELECT 'indexes',jsonb_agg(jsonb_build_object('table',t.relname,'definition',pg_get_indexdef(i.indexrelid),'valid',i.indisvalid))
    FROM pg_catalog.pg_index i JOIN targets t ON t.oid=i.indrelid
  UNION ALL
  SELECT 'constraints',jsonb_agg(jsonb_build_object('table',t.relname,'name',c.conname,'validated',c.convalidated,'definition',pg_get_constraintdef(c.oid)))
    FROM pg_catalog.pg_constraint c JOIN targets t ON t.oid=c.conrelid
  UNION ALL
  SELECT 'function_security',jsonb_agg(jsonb_build_object('function',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),
    'security_definer',p.prosecdef,'settings',p.proconfig,'acl',p.proacl::text,
    'anon_execute',has_function_privilege('anon',p.oid,'EXECUTE'),'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'),
    'service_role_execute',has_function_privilege('service_role',p.oid,'EXECUTE')))
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
  UNION ALL
  SELECT 'storage_buckets',jsonb_agg(jsonb_build_object('id',b.id,'public',b.public,'file_size_limit',b.file_size_limit,'allowed_mime_types',b.allowed_mime_types)) FROM storage.buckets b
  UNION ALL
  SELECT 'storage_policies',jsonb_agg(to_jsonb(p) ORDER BY p.tablename,p.policyname) FROM pg_catalog.pg_policies p WHERE p.schemaname='storage'
  UNION ALL
  SELECT 'legacy_invalid_counts',jsonb_build_object(
    'projects_edit_revision_check',(SELECT count(*) FROM project_scan WHERE (version > 0) IS NOT TRUE),
    'projects_document_schema_version_check',(SELECT count(*) FROM project_scan WHERE (document_schema_version IS NULL OR document_schema_version > 0) IS NOT TRUE),
    'projects_caption_object_check',(SELECT count(*) FROM project_scan WHERE (jsonb_typeof(caption_document) = 'object') IS NOT TRUE),
    'projects_source_metadata_object_check',(SELECT count(*) FROM project_scan WHERE (jsonb_typeof(source_metadata) = 'object') IS NOT TRUE),
    'projects_source_fingerprint_check',(SELECT count(*) FROM project_scan WHERE (source_fingerprint IS NULL OR (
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
  )) IS NOT TRUE),
    'projects_document_schema_agreement_check',(SELECT count(*) FROM project_scan WHERE (document_schema_version IS NULL OR (
    caption_document ? 'version'
    AND jsonb_typeof(caption_document->'version') = 'number'
    AND caption_document->'version' = to_jsonb(document_schema_version)
  )) IS NOT TRUE),
    'projects_status_check',(SELECT count(*) FROM project_scan WHERE (status IN ('draft','ready')) IS NOT TRUE),
    'projects_no_cloud_source_video_check',(SELECT count(*) FROM project_scan WHERE (NOT (source_metadata ?| ARRAY['source_video_path','sourceVideoPath','cloud_source_video_path','cloudSourceVideoPath','source_video_url','sourceVideoUrl','source_video_bucket','sourceVideoBucket'])) IS NOT TRUE)
  )
)
SELECT section,coalesce(result,'[]'::jsonb) AS result FROM sections ORDER BY section;
