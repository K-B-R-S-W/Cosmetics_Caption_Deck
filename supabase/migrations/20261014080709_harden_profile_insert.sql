-- Profiles are provisioned only by the auth.users trigger. Client roles must
-- never insert directly, including when auth.uid() is null.
drop policy if exists "Enable insert for authentication trigger" on public.profiles;

-- Make the SECURITY DEFINER identity deterministic instead of inheriting the
-- role that happened to create the function on a particular environment.
alter function public.handle_new_user() owner to postgres;
alter function public.handle_new_user() set search_path = '';

-- PUBLIC privileges are inherited by anon and authenticated, so revoke all
-- three explicitly. The postgres-owned SECURITY DEFINER trigger bypasses these
-- client grants when auth.users creates a user.
revoke insert on table public.profiles from public, anon, authenticated;

-- The function exists for the auth trigger, not as a public Data API RPC.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant insert on table public.profiles to supabase_auth_admin;
grant execute on function public.handle_new_user() to supabase_auth_admin;
