-- Checkpoint 1 read-only verification. Returns one result set, contains no
-- mutations, profile data, object paths, URLs, or secret/Vault values.

with
profile_policy_summary as (
  select
    count(*) filter (where cmd = 'INSERT') as insert_policy_count,
    coalesce(jsonb_agg(jsonb_build_object('name', policyname, 'command', cmd)
      order by policyname), '[]'::jsonb) as policies
  from pg_policies
  where schemaname = 'public'
    and tablename = 'profiles'
),
profile_relation as (
  select c.oid, c.relacl, c.relowner
  from pg_class as c
  join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'profiles'
),
profile_insert_grants as (
  select
    'public'::text as role_name,
    exists (
      select 1
      from profile_relation as r,
        aclexplode(coalesce(r.relacl, acldefault('r', r.relowner))) as acl
      where acl.grantee = 0
        and acl.privilege_type = 'INSERT'
    ) as can_insert,
    false as expected
  union all
  select 'anon', has_table_privilege('anon', 'public.profiles', 'INSERT'), false
  union all
  select 'authenticated', has_table_privilege('authenticated', 'public.profiles', 'INSERT'), false
  union all
  select 'supabase_auth_admin',
    has_table_privilege('supabase_auth_admin', 'public.profiles', 'INSERT'), true
),
handle_new_user_info as (
  select
    p.oid,
    pg_get_userbyid(p.proowner) as owner_name,
    p.prosecdef as is_security_definer,
    p.proconfig as function_settings
  from pg_proc as p
  join pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'handle_new_user'
    and p.pronargs = 0
),
handle_new_user_execute as (
  select role_name, can_execute, expected
  from (values
    ('anon'::text, has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE'), false),
    ('authenticated', has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE'), false),
    ('supabase_auth_admin', has_function_privilege('supabase_auth_admin', 'public.handle_new_user()', 'EXECUTE'), true)
  ) as grants(role_name, can_execute, expected)
),
cleanup_columns as (
  select count(*) as present_count
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'transcription_jobs'
    and column_name in (
      'cleanup_pending',
      'cleanup_attempt_count',
      'cleanup_last_error_code',
      'cleanup_next_attempt_at',
      'cleanup_operator_alert',
      'cleanup_claim_token',
      'cleanup_claimed_until'
    )
),
cleanup_functions as (
  select
    count(*) as function_count,
    count(*) filter (
      where p.prosecdef
        and exists (
          select 1 from unnest(coalesce(p.proconfig, array[]::text[])) as setting
          where setting like 'search_path=%'
        )
        and has_function_privilege('service_role', p.oid, 'EXECUTE')
        and not has_function_privilege('anon', p.oid, 'EXECUTE')
        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
    ) as secured_count
  from pg_proc as p
  join pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'cleanup_expired_jobs',
      'claim_pending_storage_cleanup',
      'mark_storage_cleanup_succeeded',
      'mark_storage_cleanup_failed'
    )
),
checks as (
  select
    'profiles_policies'::text as check_name,
    case when insert_policy_count = 0 then 'PASS' else 'FAIL' end as status,
    jsonb_build_object(
      'insert_policy_count', insert_policy_count,
      'policies', policies
    )::text as detail
  from profile_policy_summary

  union all

  select
    'profiles_insert_grant_' || role_name,
    case when can_insert = expected then 'PASS' else 'FAIL' end,
    jsonb_build_object('can_insert', can_insert, 'expected', expected)::text
  from profile_insert_grants

  union all

  select
    'handle_new_user_owner',
    case when owner_name = 'postgres' then 'PASS' else 'FAIL' end,
    jsonb_build_object('owner', owner_name)::text
  from handle_new_user_info

  union all

  select
    'handle_new_user_security',
    case
      when is_security_definer
        and exists (
          select 1 from unnest(coalesce(function_settings, array[]::text[])) as setting
          where setting like 'search_path=%'
        )
      then 'PASS' else 'FAIL'
    end,
    jsonb_build_object(
      'security_definer', is_security_definer,
      'settings', function_settings
    )::text
  from handle_new_user_info

  union all

  select
    'handle_new_user_execute_' || role_name,
    case when can_execute = expected then 'PASS' else 'FAIL' end,
    jsonb_build_object('can_execute', can_execute, 'expected', expected)::text
  from handle_new_user_execute

  union all

  select
    'auth_profile_trigger',
    case when count(*) = 1 then 'PASS' else 'FAIL' end,
    jsonb_build_object('matching_trigger_count', count(*))::text
  from information_schema.triggers
  where event_object_schema = 'auth'
    and event_object_table = 'users'
    and trigger_name = 'on_auth_user_created'

  union all

  select
    'cleanup_retry_columns',
    case when present_count = 7 then 'PASS' else 'FAIL' end,
    jsonb_build_object('present', present_count, 'expected', 7)::text
  from cleanup_columns

  union all

  select
    'cleanup_rpc_security',
    case when function_count = 4 and secured_count = 4 then 'PASS' else 'FAIL' end,
    jsonb_build_object(
      'functions_present', function_count,
      'functions_secured', secured_count,
      'expected', 4
    )::text
  from cleanup_functions

  union all

  select
    'cleanup_retry_queue',
    'INFO',
    jsonb_build_object(
      'pending', count(*) filter (where cleanup_pending),
      'due', count(*) filter (
        where cleanup_pending
          and cleanup_next_attempt_at <= clock_timestamp()
          and (cleanup_claimed_until is null or cleanup_claimed_until <= clock_timestamp())
      ),
      'operator_alerts', count(*) filter (where cleanup_operator_alert)
    )::text
  from public.transcription_jobs
)
select check_name, status, detail
from checks
order by check_name;
