-- Undoes 20261222100000_smart_styles_saved_designs.sql. Deletes every saved design.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TRIGGER IF EXISTS projects_forget_alignment_words ON public.projects;
DROP FUNCTION IF EXISTS project_private.forget_alignment_words();
DROP FUNCTION IF EXISTS public.take_smart_style_call(uuid, integer, integer);
DROP FUNCTION IF EXISTS public.delete_saved_design(uuid, uuid);
DROP FUNCTION IF EXISTS public.save_design(uuid, text, jsonb);
DROP FUNCTION IF EXISTS public.list_saved_designs(uuid);
DROP TABLE IF EXISTS public.smart_style_calls;
DROP TABLE IF EXISTS public.saved_designs;
COMMIT;
NOTIFY pgrst, 'reload schema';
