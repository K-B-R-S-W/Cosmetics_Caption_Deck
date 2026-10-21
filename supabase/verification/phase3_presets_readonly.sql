-- Read-only Phase 3.5 caption-preset verification.
-- Returns one result set and no preset payloads, user names, or credentials.
with expected_constraints(constraint_name) as (
  values
    ('caption_presets_name_length_check'::text),
    ('caption_presets_document_object_check'),
    ('caption_presets_document_version_check'),
    ('caption_presets_document_size_check'),
    ('unique_preset_name_per_user')
),
checks as (
  select
    'caption_presets_table'::text as check_name,
    case when pg_catalog.to_regclass('public.caption_presets') is not null
      then 'PASS' else 'FAIL' end as status,
    pg_catalog.jsonb_build_object(
      'exists', pg_catalog.to_regclass('public.caption_presets') is not null
    )::text as detail

  union all

  select
    'constraints',
    case when pg_catalog.count(c.oid) = 5 and pg_catalog.bool_and(c.convalidated)
      then 'PASS' else 'FAIL' end,
    pg_catalog.jsonb_build_object(
      'present', pg_catalog.array_agg(c.conname order by c.conname),
      'validated', pg_catalog.bool_and(c.convalidated)
    )::text
  from expected_constraints as expected
  left join pg_catalog.pg_constraint as c
    on c.conname = expected.constraint_name
    and c.conrelid = 'public.caption_presets'::pg_catalog.regclass

  union all

  select
    'rls_enabled',
    case when c.relrowsecurity then 'PASS' else 'FAIL' end,
    pg_catalog.jsonb_build_object('enabled', c.relrowsecurity)::text
  from pg_catalog.pg_class as c
  where c.oid = 'public.caption_presets'::pg_catalog.regclass

  union all

  select
    'owner_policies',
    case when pg_catalog.count(*) = 4
      and pg_catalog.bool_and(roles = array['authenticated']::name[])
      then 'PASS' else 'FAIL' end,
    pg_catalog.jsonb_build_object(
      'commands', pg_catalog.array_agg(cmd order by cmd),
      'count', pg_catalog.count(*)
    )::text
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and tablename = 'caption_presets'
    and policyname in (
      'Users can view their own presets',
      'Users can insert their own presets',
      'Users can update their own presets',
      'Users can delete their own presets'
    )

  union all

  select
    'limit_trigger',
    case when pg_catalog.count(*) = 1 then 'PASS' else 'FAIL' end,
    pg_catalog.jsonb_build_object('trigger_count', pg_catalog.count(*))::text
  from pg_catalog.pg_trigger
  where tgrelid = 'public.caption_presets'::pg_catalog.regclass
    and tgname = 'trg_caption_presets_enforce_limit'
    and not tgisinternal

  union all

  select
    'limit_function_security',
    case when p.oid is not null
      and pg_catalog.pg_get_userbyid(p.proowner) = 'postgres'
      and p.prosecdef
      and pg_catalog.coalesce(p.proconfig, array[]::text[]) &&
        array['search_path=""', 'search_path=']
      and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
      and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
      and not exists (
        select 1
        from information_schema.routine_privileges as rp
        where rp.specific_schema = 'public'
          and rp.routine_name = 'enforce_caption_preset_limit'
          and rp.grantee = 'PUBLIC'
          and rp.privilege_type = 'EXECUTE'
      )
      then 'PASS' else 'FAIL' end,
    pg_catalog.jsonb_build_object(
      'owner', pg_catalog.pg_get_userbyid(p.proowner),
      'security_definer', p.prosecdef,
      'settings', pg_catalog.coalesce(
        pg_catalog.array_to_string(p.proconfig, ','),
        'MISSING'
      )
    )::text
  from pg_catalog.pg_proc as p
  where p.oid = pg_catalog.to_regprocedure('public.enforce_caption_preset_limit()')

  union all

  select
    'current_owner_counts',
    case when pg_catalog.coalesce(pg_catalog.max(owner_count), 0) <= 50
      then 'PASS' else 'FAIL' end,
    pg_catalog.jsonb_build_object(
      'maximum_per_owner', pg_catalog.coalesce(pg_catalog.max(owner_count), 0),
      'owners_over_limit', pg_catalog.count(*) filter (where owner_count > 50)
    )::text
  from (
    select owner_id, pg_catalog.count(*) as owner_count
    from public.caption_presets
    group by owner_id
  ) as owner_counts

  union all

  select
    'current_invalid_rows',
    case when pg_catalog.count(*) = 0 then 'PASS' else 'FAIL' end,
    pg_catalog.jsonb_build_object('invalid_count', pg_catalog.count(*))::text
  from public.caption_presets
  where pg_catalog.char_length(pg_catalog.btrim(name)) not between 1 and 60
    or pg_catalog.jsonb_typeof(preset_document) <> 'object'
    or not (preset_document ? 'version')
    or pg_catalog.jsonb_typeof(preset_document -> 'version') <> 'number'
    or pg_catalog.octet_length(preset_document::text) >= 16384
)
select check_name, status, detail
from checks
order by check_name;
