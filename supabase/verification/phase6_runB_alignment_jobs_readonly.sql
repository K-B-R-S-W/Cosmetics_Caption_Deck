-- Read-only verification for 20261116100000_phase6_runB_alignment_jobs.sql
-- NOT APPLIED by the coding agent.
select jsonb_build_object(
  'table_exists', to_regclass('public.alignment_jobs') is not null,
  'table_columns', (
    select coalesce(jsonb_agg(column_name order by ordinal_position), '[]'::jsonb)
    from information_schema.columns
    where table_schema = 'public' and table_name = 'alignment_jobs'
  ),
  'rls_enabled', coalesce((
    select relrowsecurity from pg_class where oid = 'public.alignment_jobs'::regclass
  ), false),
  'policy_count', coalesce((
    select count(*) from pg_policy where polrelid = 'public.alignment_jobs'::regclass
  ), 0),
  'functions', (
    select coalesce(jsonb_agg(p.proname order by p.proname), '[]'::jsonb)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'enqueue_alignment_job','claim_alignment_job','get_alignment_job_context',
        'complete_alignment_job','fail_alignment_job','get_alignment_status'
      )
  ),
  'service_only_functions', (
    select count(*) = 5
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'enqueue_alignment_job','claim_alignment_job','get_alignment_job_context',
        'complete_alignment_job','fail_alignment_job'
      )
      and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
      and has_function_privilege('service_role', p.oid, 'EXECUTE')
  ),
  'status_function_authenticated', has_function_privilege(
    'authenticated', 'public.get_alignment_status(uuid,uuid)', 'EXECUTE'
  ),
  'cleanup_guard_present', (
    select count(*) >= 2
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('cleanup_expired_jobs','claim_pending_storage_cleanup')
      and pg_get_functiondef(p.oid) ilike '%alignment_jobs%'
  ),
  'no_result_document_writes', (
    select count(*) = 0
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'enqueue_alignment_job','claim_alignment_job','get_alignment_job_context',
        'complete_alignment_job','fail_alignment_job','get_alignment_status'
      )
      and pg_get_functiondef(p.oid) ilike '%result_document%'
  )
) as verification;
