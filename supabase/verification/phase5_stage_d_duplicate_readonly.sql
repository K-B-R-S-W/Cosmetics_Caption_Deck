-- Duplicate verification: SELECT-only; NOT EXECUTED. Eight exact signatures.
-- SELECT-only; authored offline, NOT EXECUTED. Supersedes 5C's four-signature
-- final-state inventory after 5D. NULL hosted settings require owner confirmation.
WITH expected(signature,definer) AS (VALUES
 ('public.duplicate_owned_project(uuid)',false),
 ('project_private.duplicate_owned_project(uuid)',true),
 ('public.create_owned_project(text)',false),
 ('public.rename_owned_project(uuid,integer,text)',false),
 ('public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',false),
 ('project_private.create_owned_project(text)',true),
 ('project_private.rename_owned_project(uuid,integer,text)',true),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',true)
)
SELECT e.signature,p.oid IS NOT NULL AS function_exists,p.prosecdef=e.definer AS security_matches,
 pg_catalog.pg_get_userbyid(p.proowner) AS owner,p.proowner='postgres'::regrole AS owner_matches,
 p.proconfig @> ARRAY['search_path=""']::text[] AS empty_search_path,
 pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
 pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
 EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
   WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
FROM expected e LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature);

-- ONE query returning ONE jsonb result: all checks, including the same function
-- matrix above. Inspect empty arrays/false grants, not just function existence.
WITH expected(signature,definer) AS (VALUES
 ('public.duplicate_owned_project(uuid)',false),
 ('project_private.duplicate_owned_project(uuid)',true),
 ('public.create_owned_project(text)',false),
 ('public.rename_owned_project(uuid,integer,text)',false),
 ('public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',false),
 ('project_private.create_owned_project(text)',true),
 ('project_private.rename_owned_project(uuid,integer,text)',true),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',true)
), functions AS (
 SELECT e.signature,p.oid IS NOT NULL AS function_exists,p.prosecdef=e.definer AS security_matches,
   pg_catalog.pg_get_userbyid(p.proowner) AS owner,p.proowner='postgres'::regrole AS owner_matches,
   p.proconfig @> ARRAY['search_path=""']::text[] AS empty_search_path,
   pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
   pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
   EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
     WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
 FROM expected e LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature)
), unexpected AS (
 SELECT p.oid::regprocedure::text AS signature
 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='project_private' AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
   AND NOT EXISTS(SELECT 1 FROM expected e WHERE pg_catalog.to_regprocedure(e.signature)=p.oid)
), private_tables AS (
 SELECT c.relname,
  pg_catalog.has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS authenticated_table,
  pg_catalog.has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,REFERENCES') AS authenticated_column,
  pg_catalog.has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS anon_table,
  pg_catalog.has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES') AS anon_column,
  EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a WHERE a.grantee=0) AS public_table,
  EXISTS(SELECT 1 FROM pg_catalog.pg_attribute att CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
    WHERE att.attrelid=c.oid AND att.attnum>0 AND NOT att.attisdropped AND a.grantee=0) AS public_column
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='project_private' AND c.relkind IN ('r','p')
), direct_table AS (
 SELECT role_name,
  pg_catalog.has_table_privilege(role_name,'public.projects','INSERT') AS direct_insert,
  pg_catalog.has_table_privilege(role_name,'public.projects','UPDATE') AS direct_update,
  pg_catalog.has_table_privilege(role_name,'public.projects','DELETE') AS direct_delete
 FROM (VALUES ('authenticated'),('anon')) roles(role_name)
), direct_columns AS (
 -- DELETE has no column-level privilege in PostgreSQL; table DELETE is above.
 SELECT role_name,a.attname,
  pg_catalog.has_column_privilege(role_name,a.attrelid,a.attnum,'INSERT') AS direct_insert,
  pg_catalog.has_column_privilege(role_name,a.attrelid,a.attnum,'UPDATE') AS direct_update
 FROM pg_catalog.pg_attribute a CROSS JOIN (VALUES ('authenticated'),('anon')) roles(role_name)
 WHERE a.attrelid='public.projects'::regclass AND a.attnum>0 AND NOT a.attisdropped
), public_writes AS (
 SELECT a.privilege_type FROM pg_catalog.pg_class c
 CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
 WHERE c.oid='public.projects'::regclass AND a.grantee=0 AND a.privilege_type IN ('INSERT','UPDATE','DELETE')
 UNION ALL
 SELECT acl.privilege_type FROM pg_catalog.pg_attribute att CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) acl
 WHERE att.attrelid='public.projects'::regclass AND att.attnum>0 AND NOT att.attisdropped
  AND acl.grantee=0 AND acl.privilege_type IN ('INSERT','UPDATE')
), title_constraint AS (
 SELECT conname,convalidated,pg_catalog.pg_get_constraintdef(oid) AS definition
 FROM pg_catalog.pg_constraint WHERE conrelid='public.projects'::regclass AND conname='projects_title_bounds_check'
)
SELECT pg_catalog.jsonb_build_object(
 'functions',(SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(f)) FROM functions f),
 'functions_pass',(SELECT pg_catalog.bool_and(COALESCE(function_exists AND security_matches AND owner_matches AND empty_search_path
    AND authenticated_execute AND NOT anon_execute AND NOT public_execute,false)) FROM functions),
 'unexpected_private_execute',COALESCE((SELECT pg_catalog.jsonb_agg(u) FROM unexpected u),'[]'::jsonb),
 'private_tables',COALESCE((SELECT pg_catalog.jsonb_agg(t) FROM private_tables t),'[]'::jsonb),
 'private_tables_pass',NOT EXISTS(SELECT 1 FROM private_tables WHERE authenticated_table OR authenticated_column OR anon_table OR anon_column OR public_table OR public_column),
 'direct_table',(SELECT pg_catalog.jsonb_agg(t) FROM direct_table t),
 'direct_columns',(SELECT pg_catalog.jsonb_agg(c) FROM direct_columns c),
 'public_project_writes',COALESCE((SELECT pg_catalog.jsonb_agg(w) FROM public_writes w),'[]'::jsonb),
 'direct_writes_denied',NOT EXISTS(SELECT 1 FROM direct_table WHERE direct_insert OR direct_update OR direct_delete)
   AND NOT EXISTS(SELECT 1 FROM direct_columns WHERE direct_insert OR direct_update) AND NOT EXISTS(SELECT 1 FROM public_writes),
 'rls_enabled',(SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.projects'::regclass),
 'title_constraint',COALESCE((SELECT pg_catalog.jsonb_agg(c) FROM title_constraint c),'[]'::jsonb),
 'title_constraint_validated',EXISTS(SELECT 1 FROM title_constraint WHERE convalidated),
 'private_schema_usage',pg_catalog.has_schema_privilege('authenticated',pg_catalog.to_regnamespace('project_private'),'USAGE'),
 'exposed_schemas',pg_catalog.current_setting('pgrst.db_schemas',true),
 'exposure_role_settings',(SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s)) FROM pg_catalog.pg_db_role_setting s
   WHERE EXISTS(SELECT 1 FROM pg_catalog.unnest(s.setconfig) v WHERE v LIKE 'pgrst.db_schemas=%'))
) AS phase5_stage_d_verification;

-- Existing function body parity with the committed Stage C / Stage D migrations.
WITH expected(signature,definer,source_hash) AS (VALUES
 ('project_private.create_owned_project(text)',true,'ee78cf382f43dcff9bd25ec950bfbb5f'),
 ('project_private.rename_owned_project(uuid,integer,text)',true,'19f74caf9c24d7edb0f3d6341b59730a'),
 ('public.create_owned_project(text)',false,'b10f016a60b8688e1e832be8bcb24492'),
 ('public.rename_owned_project(uuid,integer,text)',false,'48700d970e5d816935da175e919dab90'),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',true,'7bf79ff229e3459140eba5ce1fe12205'),
 ('public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',false,'cb42c3a2f5750a334b062e11b13f5bd1')
)
SELECT e.signature,pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n'))=e.source_hash AS existing_body_unchanged
FROM expected e LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature);

-- Full catalog ACL/policy capture for comparison with owner-supplied preflight.
SELECT c.relname,c.relacl,c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid='public.projects'::regclass;
SELECT * FROM pg_catalog.pg_policies WHERE schemaname='public' AND tablename='projects';

-- Any explicit executor beyond the owner and authenticated is unexpected.
SELECT p.oid::regprocedure::text AS signature,a.grantee::regrole AS unexpected_executor
FROM pg_catalog.pg_proc p CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
WHERE p.oid IN (pg_catalog.to_regprocedure('public.duplicate_owned_project(uuid)'),pg_catalog.to_regprocedure('project_private.duplicate_owned_project(uuid)'))
 AND a.privilege_type='EXECUTE' AND a.grantee NOT IN ('postgres'::regrole,'authenticated'::regrole);
