-- Read-only check for 20261218100000_plan2_phase5_project_storage. Every row should say PASS.
SELECT 'table exists with RLS on' AS check_name,
  CASE WHEN c.relrowsecurity THEN 'PASS' ELSE 'FAIL' END AS status
FROM pg_catalog.pg_class c WHERE c.oid = 'public.project_storage'::regclass
UNION ALL
SELECT 'browser roles cannot read the table',
  CASE WHEN NOT has_table_privilege('anon','public.project_storage','SELECT')
    AND NOT has_table_privilege('authenticated','public.project_storage','SELECT') THEN 'PASS' ELSE 'FAIL' END
UNION ALL
SELECT 'only service_role can run list_inactive_projects',
  CASE WHEN has_function_privilege('service_role','public.list_inactive_projects(timestamptz,integer)','EXECUTE')
    AND NOT has_function_privilege('anon','public.list_inactive_projects(timestamptz,integer)','EXECUTE')
    AND NOT has_function_privilege('authenticated','public.list_inactive_projects(timestamptz,integer)','EXECUTE') THEN 'PASS' ELSE 'FAIL' END
UNION ALL
SELECT 'only service_role can run expire_inactive_project',
  CASE WHEN has_function_privilege('service_role','public.expire_inactive_project(uuid,timestamptz)','EXECUTE')
    AND NOT has_function_privilege('anon','public.expire_inactive_project(uuid,timestamptz)','EXECUTE')
    AND NOT has_function_privilege('authenticated','public.expire_inactive_project(uuid,timestamptz)','EXECUTE') THEN 'PASS' ELSE 'FAIL' END
UNION ALL
SELECT 'only service_role can run list_orphan_project_storage',
  CASE WHEN has_function_privilege('service_role','public.list_orphan_project_storage(integer)','EXECUTE')
    AND NOT has_function_privilege('anon','public.list_orphan_project_storage(integer)','EXECUTE')
    AND NOT has_function_privilege('authenticated','public.list_orphan_project_storage(integer)','EXECUTE') THEN 'PASS' ELSE 'FAIL' END
UNION ALL
SELECT 'every project that existed at launch has a timer row (run right after applying; later projects get theirs when first opened)',
  CASE WHEN NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.deletion_requested_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.project_storage s WHERE s.project_id = p.id)) THEN 'PASS' ELSE 'FAIL' END;
