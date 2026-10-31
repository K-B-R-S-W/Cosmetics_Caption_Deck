-- DRAFT ONLY. NOT APPLIED.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.user_fonts) OR EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='user-fonts')
 THEN RAISE EXCEPTION 'USER_FONTS_ROLLBACK_REFUSED'; END IF;
END; $$;
DROP FUNCTION public.remove_user_font(uuid,text);
DROP FUNCTION public.add_user_font(uuid,jsonb);
DROP FUNCTION public.get_user_font(uuid,text);
DROP FUNCTION public.list_user_fonts(uuid);
DROP POLICY user_fonts_no_client_objects ON storage.objects;
DELETE FROM storage.buckets WHERE id='user-fonts';
DROP TABLE public.user_fonts;
COMMIT;
NOTIFY pgrst, 'reload schema';
