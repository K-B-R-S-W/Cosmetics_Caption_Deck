-- Phase 3.5: harden the existing user-owned caption_presets table.
-- Built-in templates remain application data and are never inserted here.
-- This migration preserves the existing unique(owner_id, name) constraint and RLS.

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'caption_presets_name_length_check'
      and conrelid = 'public.caption_presets'::pg_catalog.regclass
  ) then
    alter table public.caption_presets
      add constraint caption_presets_name_length_check
      check (pg_catalog.char_length(pg_catalog.btrim(name)) between 1 and 60)
      not valid;
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'caption_presets_document_object_check'
      and conrelid = 'public.caption_presets'::pg_catalog.regclass
  ) then
    alter table public.caption_presets
      add constraint caption_presets_document_object_check
      check (pg_catalog.jsonb_typeof(preset_document) = 'object')
      not valid;
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'caption_presets_document_version_check'
      and conrelid = 'public.caption_presets'::pg_catalog.regclass
  ) then
    alter table public.caption_presets
      add constraint caption_presets_document_version_check
      check (
        preset_document ? 'version'
        and pg_catalog.jsonb_typeof(preset_document -> 'version') = 'number'
      )
      not valid;
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'caption_presets_document_size_check'
      and conrelid = 'public.caption_presets'::pg_catalog.regclass
  ) then
    alter table public.caption_presets
      add constraint caption_presets_document_size_check
      check (pg_catalog.octet_length(preset_document::text) < 16384)
      not valid;
  end if;
end
$$;

alter table public.caption_presets
  validate constraint caption_presets_name_length_check;
alter table public.caption_presets
  validate constraint caption_presets_document_object_check;
alter table public.caption_presets
  validate constraint caption_presets_document_version_check;
alter table public.caption_presets
  validate constraint caption_presets_document_size_check;

do $$
begin
  if exists (
    select 1
    from public.caption_presets
    group by owner_id
    having pg_catalog.count(*) > 50
  ) then
    raise exception using
      errcode = '23514',
      message = 'CAPTION_PRESET_EXISTING_LIMIT_EXCEEDED';
  end if;
end
$$;

create or replace function public.enforce_caption_preset_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  preset_count integer;
begin
  if tg_op = 'UPDATE' and new.owner_id = old.owner_id then
    return new;
  end if;

  -- Serialize inserts/transfers for one owner so concurrent browser requests
  -- cannot both observe 49 rows and bypass the 50-preset cap.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.owner_id::text, 350050)
  );

  select pg_catalog.count(*)::integer
  into preset_count
  from public.caption_presets
  where owner_id = new.owner_id;

  if preset_count >= 50 then
    raise exception using
      errcode = '23514',
      message = 'CAPTION_PRESET_LIMIT_REACHED';
  end if;

  return new;
end;
$$;

alter function public.enforce_caption_preset_limit() owner to postgres;
revoke all on function public.enforce_caption_preset_limit()
  from public, anon, authenticated;

drop trigger if exists trg_caption_presets_enforce_limit
  on public.caption_presets;
create trigger trg_caption_presets_enforce_limit
  before insert or update of owner_id on public.caption_presets
  for each row execute function public.enforce_caption_preset_limit();
