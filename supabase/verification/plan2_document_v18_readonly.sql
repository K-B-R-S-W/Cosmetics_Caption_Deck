-- Read-only check for 20261217100000_plan2_document_v18. Every row should say PASS.
SELECT 'save accepts v17 and v18' AS check_name,
  CASE WHEN prosrc LIKE '%NOT IN (17,18)%' AND prosrc LIKE '%v18_keys%' THEN 'PASS' ELSE 'FAIL' END AS status
FROM pg_catalog.pg_proc
WHERE oid = 'project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)'::regprocedure
UNION ALL
SELECT 'duplicate accepts v17 and v18',
  CASE WHEN prosrc LIKE '%document_schema_version IN (17,18)%' THEN 'PASS' ELSE 'FAIL' END
FROM pg_catalog.pg_proc
WHERE oid = 'project_private.duplicate_owned_project(uuid)'::regprocedure;
