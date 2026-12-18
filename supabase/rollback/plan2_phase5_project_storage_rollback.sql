-- Removes the phase 5 storage table and functions. Stored videos stay in the bucket:
-- list them first (select media_key from public.project_storage) and delete them there.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP FUNCTION IF EXISTS public.list_orphan_project_storage(integer);
DROP FUNCTION IF EXISTS public.expire_inactive_project(uuid, timestamptz);
DROP FUNCTION IF EXISTS public.list_inactive_projects(timestamptz, integer);
DROP TABLE IF EXISTS public.project_storage;
COMMIT;
