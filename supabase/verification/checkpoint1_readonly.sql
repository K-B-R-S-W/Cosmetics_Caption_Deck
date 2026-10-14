-- Checkpoint 1 read-only verification. This file contains SELECT statements
-- only and does not expose profile rows or secret values.

select
  policyname,
  cmd,
  roles,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
  and tablename = 'profiles'
order by policyname;

select
  role_name,
  has_table_privilege(role_name, 'public.profiles', 'INSERT') as can_insert_profiles
from unnest(array['anon', 'authenticated', 'supabase_auth_admin']) as roles(role_name)
order by role_name;

select
  p.oid::regprocedure::text as function_name,
  pg_get_userbyid(p.proowner) as owner_name,
  p.prosecdef as is_security_definer,
  p.proconfig as function_settings
from pg_proc as p
join pg_namespace as n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'handle_new_user'
  and p.pronargs = 0;

select
  role_name,
  has_function_privilege(role_name, 'public.handle_new_user()', 'EXECUTE') as can_execute
from unnest(array['anon', 'authenticated', 'supabase_auth_admin']) as roles(role_name)
order by role_name;

select
  trigger_name,
  event_manipulation,
  action_timing,
  action_statement
from information_schema.triggers
where event_object_schema = 'auth'
  and event_object_table = 'users'
  and trigger_name = 'on_auth_user_created';
