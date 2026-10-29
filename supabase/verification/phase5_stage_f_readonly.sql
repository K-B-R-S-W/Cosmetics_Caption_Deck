-- Stage 5F F1; SELECT-only, ONE jsonb result. Owner-run AFTER migration application.
-- Catalog checks and counts cannot prove Storage bytes, races or SQL runtime safety.
WITH expected(signature,definer,source_hash,authenticated_execute,service_execute) AS (VALUES
 ('project_private.deletion_gate()',true,'3dc07d242b14c89e483819ef0ff9b5c1',false,false),
 ('project_private.deletion_statement_gate()',true,'c0a89d2960d74d6008ac7b3b36da6abe',false,false),
 ('project_private.deletion_capability_margin_seconds()',false,'930bd2ae77dced9df6e1bde1c46a216c',false,false),
 ('project_private.delete_owned_project(uuid,integer)',true,'a57720057cd9c04d4bfee7453a4c957a',true,false),
 ('public.delete_owned_project(uuid,integer)',false,'5e5025241c0f1eb1a0c459fcb6ffc098',true,false),
 ('project_private.project_deletion_status(uuid)',true,'5e5f9a933a263b2f415787fe9aa56fe9',true,false),
 ('public.project_deletion_status(uuid)',false,'6061065cb3716945f97d5068be7c75fc',true,false),
 ('project_private.purge_deleted_projects(uuid[],timestamp with time zone,integer)',true,'d475a8751deaa48069a71a4725bf2a6f',false,false),
 ('public.purge_deleted_projects(uuid[],timestamp with time zone,integer)',true,'186c95cfa6991587100ddc6103b6b4d8',false,true),
 ('project_private.project_deletion_ops()',true,'28a5eef3e56af61488586c682a282d4a',false,false),
 ('public.project_deletion_ops()',true,'a901732f03b7c88ec297037a79fd053e',false,true),
 ('project_private.create_owned_project(text)',true,'6905b42f462e5be108cf2c91d999dab9',true,false),
 ('project_private.rename_owned_project(uuid,integer,text)',true,'151a95ac62e322e34d05f5505a7dffb0',true,false),
 ('project_private.duplicate_owned_project(uuid)',true,'a03ca240df75b09fcc40ef5b879e40c3',true,false),
 ('project_private.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',true,'6769abc3053a8576e284f91915da73c9',true,false),
 ('project_private.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)',true,'cc25d52b8b83f3ad2f1c63193d96eb5d',true,false),
 ('public.reserve_transcription_job(uuid,uuid,bigint,uuid,text)',true,'26628a45702399bb850fd28e3e090ce0',false,true),
 ('public.reserve_transcription_media(uuid,uuid,bigint,uuid,text,bigint,text,double precision)',true,'ef5ab49e43316e8869b7782753ef4147',false,true),
 ('public.claim_transcription_job(uuid,uuid,text)',true,'8b21b0c3223dadd12066cdf7eec7b885',false,true),
 ('public.retry_transcription_job(uuid,uuid,text)',true,'9b35b02fc16d81a13a3e96c26d20e818',false,true),
 ('public.complete_transcription_job(uuid,text,jsonb,jsonb)',true,'c555da0e4ece1b4d1a377478602d9ec6',false,true),
 ('public.fail_transcription_job(uuid,text,text)',true,'cd136fa34a58853a9ff4e628632cbce9',false,true),
 ('public.acquire_transcription_slot(uuid,text)',true,'1a7b1867b597ede019db4224c6a7a406',false,true),
 ('public.release_transcription_slot(uuid,text)',true,'45aebe8301b5a93bab38d52fcbb97926',false,true),
 ('public.set_transcription_progress(uuid,text,text,integer)',true,'d64d56aa171bffcd243fa492ec1929fb',false,true),
 ('public.cancel_transcription_job(uuid,uuid)',true,'fa01a5139969125dfed7290679adb245',false,true),
 ('public.reject_transcription_upload(uuid,uuid,text)',true,'3c3328bbf9561dd2784f0e0bd76af1e6',false,true),
 ('public.cleanup_expired_jobs(integer)',true,'c86b2028f4b684e8c32ee5c3a450decb',false,true),
 ('public.claim_pending_storage_cleanup(integer,integer)',true,'51105eea020cf8b7538587b63cb4cb0c',false,true),
 ('public.mark_storage_cleanup_succeeded(uuid,uuid)',true,'c7846fb7c7141c21202d5001044e439b',false,true),
 ('public.mark_storage_cleanup_failed(uuid,uuid,text)',true,'3a9fd6abfbdcf8c88995242aae762a9c',false,true),
 ('public.recover_stale_leases()',true,'c20218c07a4db42c6acae2cae30ef30f',false,true),
 ('project_private.guard_project_deletion()',true,'ce2fa8ad7ccd00a2289b1d4a7760ff00',false,false),
 ('project_private.guard_job_deletion()',true,'7c449239c1801ddfbc4cdd7a18db77c0',false,false),
 ('project_private.guard_account_deletion()',true,'e9d9cc970d735b08e7ee2960b23c8b16',false,false),
 ('public.create_owned_project(text)',false,'b10f016a60b8688e1e832be8bcb24492',true,false),
 ('public.rename_owned_project(uuid,integer,text)',false,'48700d970e5d816935da175e919dab90',true,false),
 ('public.save_owned_project(uuid,integer,jsonb,integer,text,jsonb)',false,'cb42c3a2f5750a334b062e11b13f5bd1',true,false),
 ('public.duplicate_owned_project(uuid)',false,'d6dd2a156c8aee9b3bd23496418fac1d',true,false),
 ('public.save_owned_project_v2(uuid,integer,jsonb,integer,text,jsonb,jsonb)',false,'e193e1df3db877dcd4d37bc989c7b270',true,false)
), functions AS (
 SELECT e.signature,e.source_hash AS expected_body_hash,
   pg_catalog.md5(pg_catalog.replace(p.prosrc,E'\r\n',E'\n')) AS actual_body_hash,
   p.oid IS NOT NULL AS function_exists,p.proowner='postgres'::regrole AS owner_matches,
   p.prosecdef=e.definer AS security_matches,p.proconfig @> ARRAY['search_path=""']::text[] AS empty_search_path,
   pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
   pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute,
   NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS anon_denied,
   coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('grantee',a.grantee::regrole::text,'grant_option',a.is_grantable) ORDER BY a.grantee)
     FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.privilege_type='EXECUTE'),'[]'::jsonb) AS grantees,
   NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
     WHERE a.privilege_type='EXECUTE' AND (
       (a.grantee<>'postgres'::regrole AND NOT(a.grantee='authenticated'::regrole AND e.authenticated_execute)
         AND NOT(a.grantee='service_role'::regrole AND p.pronamespace='public'::regnamespace))
       OR (a.grantee<>'postgres'::regrole AND a.is_grantable))) AS grantees_match,
   pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')=e.authenticated_execute AS authenticated_matches,
   (NOT e.service_execute OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE'))
     AND (p.pronamespace<>'project_private'::regnamespace OR NOT pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')) AS service_matches
 FROM expected e LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature)
), private_grants AS (
 SELECT c.relname,'table'::text AS kind,a.grantee::regrole::text AS grantee
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
 WHERE n.nspname='project_private' AND c.relkind IN ('r','p','S') AND a.grantee<>c.relowner
 UNION ALL
 SELECT c.relname,'column',a.grantee::regrole::text FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_catalog.pg_attribute att ON att.attrelid=c.oid CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
 WHERE n.nspname='project_private' AND a.grantee<>c.relowner
), direct_writes AS (
 SELECT role_name,table_name,pg_catalog.has_table_privilege(role_name,table_name,'INSERT,UPDATE,DELETE')
   OR pg_catalog.has_any_column_privilege(role_name,table_name,'INSERT,UPDATE') AS allowed
 FROM (VALUES('anon'),('authenticated')) roles(role_name) CROSS JOIN (VALUES('public.projects'),('public.transcription_jobs')) targets(table_name)
), public_writes AS (
 SELECT a.privilege_type FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
 WHERE c.oid IN ('public.projects'::regclass,'public.transcription_jobs'::regclass) AND a.grantee=0 AND a.privilege_type IN ('INSERT','UPDATE','DELETE')
 UNION ALL
 SELECT a.privilege_type FROM pg_catalog.pg_attribute att CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
 WHERE att.attrelid IN ('public.projects'::regclass,'public.transcription_jobs'::regclass) AND a.grantee=0 AND a.privilege_type IN ('INSERT','UPDATE')
), unexpected_private AS (
 SELECT p.oid::regprocedure::text AS signature FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='project_private' AND (pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
   OR pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
   OR (pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AND NOT EXISTS(
     SELECT 1 FROM expected e WHERE pg_catalog.to_regprocedure(e.signature)=p.oid AND e.authenticated_execute)))
), constraints AS (
 SELECT c.conrelid::regclass::text AS relation,c.conname,c.contype,c.convalidated,pg_catalog.pg_get_constraintdef(c.oid) AS definition,
   pg_catalog.obj_description(c.oid,'pg_constraint') AS marker
 FROM pg_catalog.pg_constraint c WHERE c.conrelid='project_private.project_deletions'::regclass
   OR (c.conrelid='public.projects'::regclass AND c.conname='projects_deletion_lifecycle_check')
), expected_triggers(table_name,trigger_name,function_signature,expected_type) AS (VALUES
 ('public.profiles','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.projects','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_jobs','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_execution_slots','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.user_usage_daily','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_storage_capacity','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_reservation_config','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_execution_config','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.transcription_reservation_attempts','phase5f_statement_gate','project_private.deletion_statement_gate()',30),
 ('public.projects','phase5f_project_guard','project_private.guard_project_deletion()',31),
 ('public.transcription_jobs','phase5f_job_guard','project_private.guard_job_deletion()',31),
 ('public.profiles','phase5f_account_guard','project_private.guard_account_deletion()',11)
), triggers AS (
 SELECT e.*,t.tgenabled,t.tgtype,t.tgfoid=pg_catalog.to_regprocedure(e.function_signature) AS function_matches,
   pg_catalog.pg_get_triggerdef(t.oid) AS definition
 FROM expected_triggers e LEFT JOIN pg_catalog.pg_trigger t ON t.tgrelid=pg_catalog.to_regclass(e.table_name) AND t.tgname=e.trigger_name AND NOT t.tgisinternal
), policies AS (
 SELECT p.polrelid::regclass::text AS relation,p.polname,p.polcmd,p.polroles,p.polpermissive,
   pg_catalog.pg_get_expr(p.polqual,p.polrelid) AS predicate,
   pg_catalog.obj_description(p.oid,'pg_policy')='phase5-f1:'||pg_catalog.md5(pg_catalog.pg_get_expr(p.polqual,p.polrelid)) AS marker_matches
 FROM pg_catalog.pg_policy p WHERE p.polrelid IN ('public.projects'::regclass,'public.transcription_jobs'::regclass)
), indexes AS (
 SELECT c.relname,i.indisready,i.indisvalid,pg_catalog.pg_get_indexdef(i.indexrelid) AS definition
 FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid=i.indexrelid
 WHERE i.indexrelid IN (pg_catalog.to_regclass('public.projects_deletion_due'),pg_catalog.to_regclass('project_private.project_deletions_due'))
)
SELECT pg_catalog.jsonb_build_object(
 'functions',(SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(f) ORDER BY signature) FROM functions f),
 'function_bodies_hash_list',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('signature',signature,'expected',expected_body_hash,'actual',actual_body_hash) ORDER BY signature) FROM functions),
 'functions_pass',(SELECT pg_catalog.bool_and(coalesce(function_exists AND owner_matches AND security_matches AND empty_search_path AND anon_denied AND grantees_match AND authenticated_matches AND service_matches AND expected_body_hash=actual_body_hash,false)) FROM functions),
 'unexpected_private_execute',coalesce((SELECT pg_catalog.jsonb_agg(u) FROM unexpected_private u),'[]'::jsonb),
 'private_table_grants',coalesce((SELECT pg_catalog.jsonb_agg(g) FROM private_grants g),'[]'::jsonb),
 'private_tables_pass',NOT EXISTS(SELECT 1 FROM private_grants),
 'direct_table_writes',(SELECT pg_catalog.jsonb_agg(d) FROM direct_writes d),
 'direct_writes_denied',NOT EXISTS(SELECT 1 FROM direct_writes WHERE allowed) AND NOT EXISTS(SELECT 1 FROM public_writes),
 'constraints',(SELECT pg_catalog.jsonb_agg(c) FROM constraints c),
 'constraints_validated',(SELECT pg_catalog.bool_and(convalidated) FROM constraints)
   AND EXISTS(SELECT 1 FROM constraints WHERE relation='projects' OR relation='public.projects')
   AND NOT EXISTS(SELECT 1 FROM constraints WHERE contype='f'),
 'triggers',(SELECT pg_catalog.jsonb_agg(t) FROM triggers t),
 'triggers_pass',(SELECT pg_catalog.bool_and(coalesce(tgenabled='O' AND function_matches AND tgtype=expected_type,false)) FROM triggers),
 'policies',(SELECT pg_catalog.jsonb_agg(p) FROM policies p),
 'read_policies_pass',(SELECT count(*)=2 AND pg_catalog.bool_and(coalesce(marker_matches,false) AND polroles=ARRAY['authenticated'::regrole::oid] AND polpermissive AND predicate LIKE '%deletion_requested_at%') FROM policies WHERE polcmd='r'),
 'indexes',(SELECT pg_catalog.jsonb_agg(i) FROM indexes i),
 'indexes_ready',(SELECT count(*)=2 AND pg_catalog.bool_and(indisready AND indisvalid) FROM indexes),
 'lifecycle_anomalies',(SELECT count(*) FROM public.projects p WHERE p.deletion_requested_at IS NOT NULL AND (
   p.purge_after IS NULL OR p.caption_document<>'{}'::jsonb OR p.document_schema_version IS NOT NULL OR p.source_metadata<>'{}'::jsonb OR p.source_fingerprint IS NOT NULL OR p.title<>'Deleted project'
   OR NOT EXISTS(SELECT 1 FROM project_private.project_deletions d WHERE d.project_id=p.id AND d.owner_id=p.owner_id AND d.requested_at=p.deletion_requested_at AND d.purge_after=p.purge_after))),
 'job_anomalies',(SELECT count(*) FROM public.transcription_jobs j JOIN public.projects p ON p.id=j.project_id WHERE p.deletion_requested_at IS NOT NULL AND (
   j.owner_id<>p.owner_id OR j.status IN ('reserved','uploading','queued','processing') OR j.result_document IS NOT NULL OR j.result_metadata IS NOT NULL OR j.retry_available_until IS NOT NULL OR j.lease_owner IS NOT NULL OR j.lease_expiry IS NOT NULL OR j.usage_reservation_released_at IS NULL)),
 'missing_project_receipts',(SELECT count(*) FROM project_private.project_deletions d WHERE d.state<>'purged' AND NOT EXISTS(SELECT 1 FROM public.projects p WHERE p.id=d.project_id AND p.owner_id=d.owner_id)),
 'ledger_rls',(SELECT relrowsecurity AND relowner='postgres'::regrole FROM pg_catalog.pg_class WHERE oid='project_private.project_deletions'::regclass),
 'project_rls',(SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.projects'::regclass),
 'jobs_rls',(SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.transcription_jobs'::regclass),
 'private_schema_usage',pg_catalog.has_schema_privilege('authenticated','project_private','USAGE'),
 'exposed_schemas',pg_catalog.current_setting('pgrst.db_schemas',true),
 'exposure_role_settings',(SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x)) FROM pg_catalog.pg_db_role_setting x WHERE EXISTS(SELECT 1 FROM pg_catalog.unnest(x.setconfig) v WHERE v LIKE 'pgrst.db_schemas=%')),
 'runtime_proof','NOT RUN: catalog/data counts cannot prove Storage reconciliation, lock safety, capability expiry or worker truthfulness'
) AS phase5_stage_f_verification;
