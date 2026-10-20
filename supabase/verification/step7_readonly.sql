-- Read-only Step 7 verification. Returns one result set and no object paths,
-- payloads, response bodies, credentials, or Vault values.
with function_checks(signature, expected_name) as (
  values
    ('public.claim_transcription_job(uuid,uuid,text)'::text, 'claim_transcription_job'::text),
    ('public.retry_transcription_job(uuid,uuid,text)', 'retry_transcription_job'),
    ('public.complete_transcription_job(uuid,text,jsonb,jsonb)', 'complete_transcription_job'),
    ('public.fail_transcription_job(uuid,text,text)', 'fail_transcription_job'),
    ('public.recover_stale_leases()', 'recover_stale_leases')
),
checks as (
  select
    'step7_columns'::text as check_name,
    case when count(*) = 5 then 'PASS' else 'FAIL' end as status,
    jsonb_build_object('present', array_agg(column_name order by column_name))::text as detail
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'transcription_jobs'
    and column_name in (
      'result_document', 'result_metadata', 'retry_available_until',
      'usage_reservation_released_at', 'usage_completion_recorded_at'
    )

  union all

  select
    'retry_window_config',
    case when count(*) = 1
      and max((to_jsonb(c) ->> 'retry_window_seconds')::integer) = 7200
      then 'PASS' else 'FAIL' end,
    jsonb_build_object(
      'row_count', count(*),
      'retry_window_seconds', max((to_jsonb(c) ->> 'retry_window_seconds')::integer)
    )::text
  from public.transcription_reservation_config as c
  where c.singleton

  union all

  select
    'step7_function_owner_search_path',
    case when count(p.oid) = 5
      and bool_and(pg_get_userbyid(p.proowner) = 'postgres')
      and bool_and(coalesce(p.proconfig, array[]::text[]) && array['search_path=""', 'search_path='])
      then 'PASS' else 'FAIL' end,
    jsonb_build_object(
      'matching_functions', count(*),
      'owners', array_agg(distinct pg_get_userbyid(p.proowner)),
         'settings', array_agg(distinct coalesce(array_to_string(p.proconfig, ','), 'MISSING'))
    )::text
  from function_checks as f
  left join pg_proc as p on p.oid = to_regprocedure(f.signature)

  union all

  select
    'step7_function_execute_grants',
    case when count(p.oid) = 5 and bool_and(
      has_function_privilege('service_role', p.oid, 'EXECUTE')
      and not has_function_privilege('anon', p.oid, 'EXECUTE')
      and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
    ) then 'PASS' else 'FAIL' end,
    jsonb_build_object('checked_functions', count(p.oid))::text
  from function_checks as f
  left join pg_proc as p on p.oid = to_regprocedure(f.signature)

  union all

  select
    'processing_without_lease',
    case when count(*) = 0 then 'PASS' else 'FAIL' end,
    jsonb_build_object('job_count', count(*))::text
  from public.transcription_jobs as tj
  where tj.status = 'processing'
    and (
      to_jsonb(tj) ->> 'lease_owner' is null
      or to_jsonb(tj) ->> 'lease_expiry' is null
    )

  union all

  select
    'retry_state_inconsistent',
    case when count(*) = 0 then 'PASS' else 'FAIL' end,
    jsonb_build_object('job_count', count(*))::text
  from public.transcription_jobs as tj
  where to_jsonb(tj) ->> 'retry_available_until' is not null
    and (
      tj.status not in ('failed', 'timed_out')
      or tj.attempt_count <> 1
      or not tj.cleanup_pending
      or tj.audio_path is null
    )

  union all

  select
    'terminal_audio_not_cleanup_pending',
    case when count(*) = 0 then 'PASS' else 'FAIL' end,
    jsonb_build_object('job_count', count(*))::text
  from public.transcription_jobs as tj
  where tj.status in ('completed', 'failed', 'timed_out')
    and tj.audio_path is not null
    and not tj.cleanup_pending

  union all

  select
    'usage_release_marker_missing',
    case when count(*) = 0 then 'PASS' else 'FAIL' end,
    jsonb_build_object('job_count', count(*))::text
  from public.transcription_jobs as tj
  where tj.status in ('completed', 'failed', 'expired', 'timed_out')
    and to_jsonb(tj) ->> 'usage_reservation_released_at' is null

  union all

  select
    'completion_marker_inconsistent',
    case when count(*) = 0 then 'PASS' else 'FAIL' end,
    jsonb_build_object('job_count', count(*))::text
  from public.transcription_jobs as tj
  where (tj.status = 'completed') is distinct from
    (to_jsonb(tj) ->> 'usage_completion_recorded_at' is not null)

  union all

  select
    'storage_capacity',
    case when count(*) = 1 and min(reserved_bytes) >= 0 then 'PASS' else 'FAIL' end,
    jsonb_build_object('row_count', count(*), 'reserved_bytes', min(reserved_bytes))::text
  from public.transcription_storage_capacity
  where singleton
)
select check_name, status, detail
from checks
order by check_name;
