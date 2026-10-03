create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_catalog, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Users can view their own profile" on public.profiles;
create policy "Users can view their own profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "Enable insert for authentication trigger" on public.profiles;
create policy "Enable insert for authentication trigger"
  on public.profiles for insert
  with check ((select auth.uid()) = id or auth.uid() is null);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog, pg_temp
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data->>'full_name',
      new.raw_user_meta_data->>'display_name',
      split_part(new.email, '@', 1)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

grant usage on schema public to supabase_auth_admin;
revoke all on table public.profiles from supabase_auth_admin;
grant insert on table public.profiles to supabase_auth_admin;
grant execute on function public.handle_new_user() to supabase_auth_admin;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'Untitled Caption Project',
  caption_document jsonb not null default '{}'::jsonb,
  source_metadata jsonb not null default '{}'::jsonb,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_projects_owner_id on public.projects(owner_id);

alter table public.projects enable row level security;

drop policy if exists "Users can view their own projects" on public.projects;
create policy "Users can view their own projects"
  on public.projects for select
  to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "Users can insert their own projects" on public.projects;
create policy "Users can insert their own projects"
  on public.projects for insert
  to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Users can update their own projects" on public.projects;
create policy "Users can update their own projects"
  on public.projects for update
  to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Users can delete their own projects" on public.projects;
create policy "Users can delete their own projects"
  on public.projects for delete
  to authenticated
  using ((select auth.uid()) = owner_id);

drop trigger if exists trg_projects_updated_at on public.projects;
create trigger trg_projects_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

create table if not exists public.user_usage_daily (
  user_id uuid not null references public.profiles(id) on delete cascade,
  usage_date date not null default ((now() at time zone 'utc')::date),
  reserved_count int not null default 0,
  completed_count int not null default 0,
  reserved_audio_bytes bigint not null default 0,
  completed_audio_bytes bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_date)
);

create index if not exists idx_user_usage_daily_lookup on public.user_usage_daily(user_id, usage_date);

alter table public.user_usage_daily enable row level security;

drop policy if exists "Users can view their own daily usage" on public.user_usage_daily;
create policy "Users can view their own daily usage"
  on public.user_usage_daily for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop trigger if exists trg_user_usage_daily_updated_at on public.user_usage_daily;
create trigger trg_user_usage_daily_updated_at
  before update on public.user_usage_daily
  for each row execute function public.set_updated_at();

create table if not exists public.transcription_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  audio_path text not null,
  expected_audio_bytes bigint not null,
  actual_audio_bytes bigint,
  status text not null default 'reserved' check (status in ('reserved', 'uploading', 'queued', 'processing', 'completed', 'failed', 'expired')),
  model text not null,
  attempt_count int not null default 0,
  lease_owner text,
  lease_expiry timestamptz,
  error_code text,
  requested_at timestamptz not null default now(),
  uploaded_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_transcription_jobs_owner_id on public.transcription_jobs(owner_id);
create index if not exists idx_transcription_jobs_project_id on public.transcription_jobs(project_id);
create index if not exists idx_transcription_jobs_lease_expiry on public.transcription_jobs(lease_expiry) where status = 'processing';

create unique index if not exists idx_active_transcription_job_per_user
  on public.transcription_jobs (owner_id)
  where status in ('reserved', 'uploading', 'queued', 'processing');

alter table public.transcription_jobs enable row level security;

drop policy if exists "Users can view their own transcription jobs" on public.transcription_jobs;
create policy "Users can view their own transcription jobs"
  on public.transcription_jobs for select
  to authenticated
  using ((select auth.uid()) = owner_id);

drop trigger if exists trg_transcription_jobs_updated_at on public.transcription_jobs;
create trigger trg_transcription_jobs_updated_at
  before update on public.transcription_jobs
  for each row execute function public.set_updated_at();

create table if not exists public.caption_presets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  preset_document jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint unique_preset_name_per_user unique (owner_id, name)
);

create index if not exists idx_caption_presets_owner_id on public.caption_presets(owner_id);

alter table public.caption_presets enable row level security;

drop policy if exists "Users can view their own presets" on public.caption_presets;
create policy "Users can view their own presets"
  on public.caption_presets for select
  to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "Users can insert their own presets" on public.caption_presets;
create policy "Users can insert their own presets"
  on public.caption_presets for insert
  to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Users can update their own presets" on public.caption_presets;
create policy "Users can update their own presets"
  on public.caption_presets for update
  to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Users can delete their own presets" on public.caption_presets;
create policy "Users can delete their own presets"
  on public.caption_presets for delete
  to authenticated
  using ((select auth.uid()) = owner_id);

drop trigger if exists trg_caption_presets_updated_at on public.caption_presets;
create trigger trg_caption_presets_updated_at
  before update on public.caption_presets
  for each row execute function public.set_updated_at();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'transcription-audio',
  'transcription-audio',
  false,
  52428800,
  array['audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/mpeg', 'audio/webm', 'audio/ogg']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 52428800,
  allowed_mime_types = array['audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/mpeg', 'audio/webm', 'audio/ogg'];

drop policy if exists "Authenticated users can upload own audio" on storage.objects;
drop policy if exists "Authenticated users can read own audio" on storage.objects;
drop policy if exists "Authenticated users can delete own audio" on storage.objects;
