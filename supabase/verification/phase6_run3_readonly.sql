-- Run 3C: SELECT-only owner-run report. NOT RUN by the implementation agent.
-- Intended after the draft migration and before enabling own-key jobs.
-- Catalog settings and counts cannot prove locks, RLS isolation or runtime behavior.
WITH key_table AS (
  SELECT c.* FROM pg_catalog.pg_class c
  WHERE c.oid = pg_catalog.to_regclass('public.provider_keys')
), key_table_acl AS (
  SELECT a.* FROM key_table t
  CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(t.relacl, pg_catalog.acldefault('r', t.relowner))) a
), key_column_acl AS (
  SELECT acl.* FROM pg_catalog.pg_attribute a
  CROSS JOIN LATERAL pg_catalog.aclexplode(a.attacl) acl
  WHERE a.attrelid = pg_catalog.to_regclass('public.provider_keys') AND a.attnum > 0 AND NOT a.attisdropped
), client_roles AS (
  SELECT oid, rolname FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated')
), job_mode AS (
  SELECT a.*, pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS default_expression
  FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE a.attrelid = pg_catalog.to_regclass('public.transcription_jobs') AND a.attname = 'key_mode' AND NOT a.attisdropped
), expected_functions(signature) AS (VALUES
  ('public.reserve_own_transcription_job(uuid,uuid,bigint,uuid,text)'),
  ('public.reserve_own_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)'),
  ('public.complete_own_transcription_job(uuid,text,jsonb,jsonb)')
), functions AS (
  SELECT e.signature, p.* FROM expected_functions e
  LEFT JOIN pg_catalog.pg_proc p ON p.oid = pg_catalog.to_regprocedure(e.signature)
), cleanup AS (
  SELECT p.* FROM pg_catalog.pg_proc p WHERE p.oid = pg_catalog.to_regprocedure('public.cleanup_expired_jobs(integer)')
), checks(check_name, passed, detail) AS (
  SELECT 'provider_keys_exists_rls',
    EXISTS (SELECT 1 FROM key_table WHERE relkind = 'r' AND relrowsecurity),
    pg_catalog.jsonb_build_object('exists', EXISTS (SELECT 1 FROM key_table), 'rls', (SELECT relrowsecurity FROM key_table))
  UNION ALL
  SELECT 'provider_keys_zero_policies', EXISTS (SELECT 1 FROM key_table)
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid = pg_catalog.to_regclass('public.provider_keys')),
    pg_catalog.jsonb_build_object('policy_count', (SELECT count(*) FROM pg_catalog.pg_policy WHERE polrelid = pg_catalog.to_regclass('public.provider_keys')))
  UNION ALL
  SELECT 'provider_keys_no_client_grants', EXISTS (SELECT 1 FROM key_table)
    AND (SELECT count(*) FROM client_roles) = 2
    AND NOT EXISTS (SELECT 1 FROM key_table_acl WHERE grantee = 0 OR grantee IN (SELECT oid FROM client_roles))
    AND NOT EXISTS (SELECT 1 FROM key_column_acl WHERE grantee = 0 OR grantee IN (SELECT oid FROM client_roles))
    AND NOT EXISTS (SELECT 1 FROM client_roles r CROSS JOIN key_table t
      WHERE pg_catalog.has_table_privilege(r.oid, t.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR pg_catalog.has_any_column_privilege(r.oid, t.oid, 'SELECT,INSERT,UPDATE,REFERENCES')),
    pg_catalog.jsonb_build_object('client_table_grants', (SELECT count(*) FROM key_table_acl WHERE grantee = 0 OR grantee IN (SELECT oid FROM client_roles)),
      'client_column_grants', (SELECT count(*) FROM key_column_acl WHERE grantee = 0 OR grantee IN (SELECT oid FROM client_roles)))
  UNION ALL
  SELECT 'provider_keys_service_grants', EXISTS (SELECT 1 FROM key_table t
      WHERE pg_catalog.has_table_privilege('service_role', t.oid, 'SELECT')
        AND pg_catalog.has_table_privilege('service_role', t.oid, 'INSERT')
        AND pg_catalog.has_table_privilege('service_role', t.oid, 'UPDATE')
        AND pg_catalog.has_table_privilege('service_role', t.oid, 'DELETE')),
    pg_catalog.jsonb_build_object('required_privileges', 'SELECT,INSERT,UPDATE,DELETE')
  UNION ALL
  SELECT 'key_mode_column', EXISTS (SELECT 1 FROM job_mode WHERE atttypid = 'text'::regtype AND attnotnull AND default_expression = '''shared''::text'),
    pg_catalog.jsonb_build_object('exists', EXISTS (SELECT 1 FROM job_mode), 'default', (SELECT default_expression FROM job_mode))
  UNION ALL
  SELECT 'key_mode_check', EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint c JOIN job_mode a ON a.attrelid = c.conrelid AND c.conkey = ARRAY[a.attnum]
    WHERE c.conname = 'transcription_jobs_key_mode_check' AND c.contype = 'c' AND c.convalidated
      AND lower(pg_catalog.regexp_replace(pg_catalog.pg_get_expr(c.conbin, c.conrelid), '[[:space:]()]', '', 'g')) = 'key_mode=anyarray[''shared''::text,''own''::text]'),
    pg_catalog.jsonb_build_object('definition', (SELECT pg_catalog.pg_get_constraintdef(c.oid) FROM pg_catalog.pg_constraint c
      WHERE c.conrelid = pg_catalog.to_regclass('public.transcription_jobs') AND c.conname = 'transcription_jobs_key_mode_check'))
  UNION ALL
  SELECT 'function:' || f.signature, f.oid IS NOT NULL AND f.prosecdef AND f.proowner = 'postgres'::regrole
    AND f.proconfig @> ARRAY['search_path=""', 'lock_timeout=5s']::text[]
    AND pg_catalog.has_function_privilege('service_role', f.oid, 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('anon', f.oid, 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('authenticated', f.oid, 'EXECUTE')
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(f.proacl, pg_catalog.acldefault('f', f.proowner))) a
      WHERE a.privilege_type = 'EXECUTE' AND a.grantee <> f.proowner
        AND (a.grantee <> 'service_role'::regrole OR a.is_grantable)),
    pg_catalog.jsonb_build_object('exists', f.oid IS NOT NULL, 'security_definer', f.prosecdef, 'settings', f.proconfig)
  FROM functions f
  UNION ALL
  SELECT 'cleanup_released_at_guard', EXISTS (SELECT 1 FROM cleanup
      WHERE proconfig @> ARRAY['search_path=""', 'lock_timeout=5s']::text[] AND prosecdef
        AND lower(prosrc) LIKE '%if r.usage_reservation_released_at is null then%'
        AND pg_catalog.md5(pg_catalog.replace(prosrc, E'\r\n', E'\n')) = '50756e2f1aa347bb97d038156088b807'),
    pg_catalog.jsonb_build_object('exists', EXISTS (SELECT 1 FROM cleanup), 'body_matches',
      (SELECT pg_catalog.md5(pg_catalog.replace(prosrc, E'\r\n', E'\n')) = '50756e2f1aa347bb97d038156088b807' FROM cleanup))
  UNION ALL
  SELECT 'no_own_jobs_before_enablement', count(*) FILTER (WHERE to_jsonb(j)->>'key_mode' = 'own') = 0,
    pg_catalog.jsonb_build_object('own_job_count', count(*) FILTER (WHERE to_jsonb(j)->>'key_mode' = 'own'))
  FROM public.transcription_jobs j
)
SELECT check_name, CASE WHEN passed IS TRUE THEN 'PASS' ELSE 'FAIL' END AS status, detail
FROM checks ORDER BY check_name;
