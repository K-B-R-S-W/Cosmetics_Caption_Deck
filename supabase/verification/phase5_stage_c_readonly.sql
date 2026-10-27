-- SELECT-only catalog verification; not executed by the implementation agent.
WITH expected(signature,definer) AS (VALUES
 ('public.create_owned_project(text)',false),
 ('public.rename_owned_project(uuid,integer,text)',false),
 ('project_private.create_owned_project(text)',true),
 ('project_private.rename_owned_project(uuid,integer,text)',true)
)
SELECT e.signature,p.oid IS NOT NULL AS exists,p.prosecdef=e.definer AS security_matches,
 pg_catalog.pg_get_userbyid(p.proowner) AS owner,p.proowner='postgres'::regrole AS owner_matches,p.proconfig,
 p.proconfig @> ARRAY['search_path=""']::text[] AS empty_search_path,
 pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
 pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
 EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
FROM expected e LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature);
-- This must return no rows: no additional private authenticated callable function.
SELECT p.oid::regprocedure AS unexpected_authenticated_execute
FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='project_private'
 AND p.oid::regprocedure::text NOT IN ('project_private.create_owned_project(text)','project_private.rename_owned_project(uuid,integer,text)')
 AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE');
SELECT pg_catalog.has_schema_privilege('authenticated',pg_catalog.to_regnamespace('project_private'),'USAGE') AS authenticated_schema_usage,
 pg_catalog.current_setting('pgrst.db_schemas',true) AS exposed_schemas,
 NOT ('project_private' = ANY(pg_catalog.regexp_split_to_array(pg_catalog.current_setting('pgrst.db_schemas',true),'\s*,\s*'))) AS private_not_exposed,
 pg_catalog.current_setting('pgrst.db_extra_search_path',true) AS extra_search_path;
-- Inspect configured role/database overrides too; NULL settings are not proof
-- of hosted API configuration. Owner must confirm Dashboard exposure independently.
SELECT s.setdatabase,s.setrole,s.setconfig FROM pg_catalog.pg_db_role_setting s
WHERE EXISTS (SELECT 1 FROM pg_catalog.unnest(s.setconfig) v WHERE v LIKE 'pgrst.db_schemas=%');
SELECT pg_catalog.has_table_privilege('authenticated','public.projects','INSERT') AS direct_insert,
 pg_catalog.has_table_privilege('authenticated','public.projects','UPDATE') AS direct_update,
 pg_catalog.has_table_privilege('authenticated','public.projects','DELETE') AS direct_delete,
 pg_catalog.has_table_privilege('authenticated','public.projects','SELECT') AS owner_select;
SELECT a.attname,pg_catalog.has_column_privilege('authenticated',a.attrelid,a.attnum,'INSERT') AS direct_column_insert,
 pg_catalog.has_column_privilege('authenticated',a.attrelid,a.attnum,'UPDATE') AS direct_column_update
FROM pg_catalog.pg_attribute a WHERE a.attrelid='public.projects'::regclass AND a.attnum>0 AND NOT a.attisdropped;
SELECT c.relname,c.relrowsecurity,p.polname,pg_catalog.pg_get_expr(p.polqual,p.polrelid) AS using_expression,
 pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid) AS check_expression
FROM pg_catalog.pg_class c LEFT JOIN pg_catalog.pg_policy p ON p.polrelid=c.oid WHERE c.oid='public.projects'::regclass;
SELECT conname,convalidated,pg_catalog.pg_get_constraintdef(oid) AS definition
FROM pg_catalog.pg_constraint WHERE conrelid='public.projects'::regclass AND conname='projects_title_bounds_check';
SELECT pg_catalog.count(*) AS invalid_title_count FROM public.projects
WHERE title IS NULL OR title ~ U&'[\0001-\001F\007F-\009F\2028\2029]'
 OR pg_catalog.char_length(pg_catalog.btrim(title,U&' \00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\202F\205F\3000\FEFF')) NOT BETWEEN 1 AND 120;
-- No private-table privileges should exist (no private tables are created here).
SELECT c.relname,a.privilege_type FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
WHERE n.nspname='project_private' AND c.relkind IN ('r','p') AND (a.grantee=0 OR a.grantee IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('anon','authenticated')));

SELECT c.relname,
 pg_catalog.has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS authenticated_table_privilege,
 pg_catalog.has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,REFERENCES') AS authenticated_column_privilege
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='project_private' AND c.relkind IN ('r','p');
