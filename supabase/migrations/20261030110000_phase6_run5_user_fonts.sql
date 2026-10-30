-- PHASE 6 RUN 5: DRAFT ONLY. NOT APPLIED. Feature defaults off.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE public.user_fonts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
 family_name text NOT NULL CHECK (family_name ~ '^Imported_[0-9a-f]{64}$'),
 format text NOT NULL CHECK (format IN ('ttf','otf')),
 kind text NOT NULL CHECK (kind IN ('unicode','legacy_fm')),
 script text NOT NULL CHECK (script IN ('sinhala','english','both')),
 byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 4194304),
 sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
 storage_path text NOT NULL,
 license_attested boolean NOT NULL CHECK (license_attested),
 license_attested_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 coverage integer[] NOT NULL CHECK (cardinality(coverage) BETWEEN 1 AND 512 AND 0 <= ALL(coverage) AND 1114111 >= ALL(coverage)),
 partial boolean NOT NULL,
 legacy_eligible boolean NOT NULL,
 UNIQUE(owner_id,sha256),
 CHECK (storage_path = owner_id::text || '/' || sha256),
 CHECK (family_name = 'Imported_' || sha256),
 CHECK (kind <> 'legacy_fm' OR script = 'sinhala')
);
ALTER TABLE public.user_fonts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_fonts FROM PUBLIC, anon, authenticated, service_role;
-- All metadata access, including service-role access, uses the owner-scoped RPCs.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES ('user-fonts','user-fonts',false,4194304,ARRAY['font/ttf','font/otf']);
-- Restrictive denial prevents broad existing permissive policies from exposing
-- this private bucket to direct client access. Server verifies owner via RPC.
CREATE POLICY user_fonts_no_client_objects ON storage.objects AS RESTRICTIVE
 FOR ALL TO anon, authenticated
 USING (bucket_id <> 'user-fonts') WITH CHECK (bucket_id <> 'user-fonts');

CREATE FUNCTION public.list_user_fonts(p_owner uuid) RETURNS SETOF public.user_fonts
 LANGUAGE sql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s'
 AS $$ SELECT * FROM public.user_fonts WHERE owner_id=p_owner ORDER BY created_at; $$;
CREATE FUNCTION public.get_user_font(p_owner uuid,p_hash text) RETURNS SETOF public.user_fonts
 LANGUAGE sql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s'
 AS $$ SELECT * FROM public.user_fonts WHERE owner_id=p_owner AND sha256=p_hash; $$;
CREATE FUNCTION public.add_user_font(p_owner uuid,p_font jsonb) RETURNS SETOF public.user_fonts
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
BEGIN
 PERFORM 1 FROM public.profiles WHERE id=p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FONT_UNAVAILABLE'; END IF;
 IF EXISTS(SELECT 1 FROM public.user_fonts WHERE owner_id=p_owner AND sha256=p_font->>'sha256') THEN RAISE EXCEPTION 'FONT_DUPLICATE'; END IF;
 IF (SELECT pg_catalog.count(*) FROM public.user_fonts WHERE owner_id=p_owner)>=20 THEN RAISE EXCEPTION 'FONT_LIMIT'; END IF;
 RETURN QUERY INSERT INTO public.user_fonts(owner_id,display_name,family_name,format,kind,script,byte_size,sha256,storage_path,license_attested,coverage,partial,legacy_eligible)
 VALUES(p_owner,p_font->>'displayName',p_font->>'familyName',p_font->>'format',p_font->>'kind',p_font->>'script',
 (p_font->>'byteSize')::integer,p_font->>'sha256',p_owner::text||'/'||(p_font->>'sha256'),true,
 ARRAY(SELECT pg_catalog.jsonb_array_elements_text(p_font->'coverage')::integer),(p_font->>'partial')::boolean,(p_font->>'legacyEligible')::boolean) RETURNING *;
END; $$;
CREATE FUNCTION public.remove_user_font(p_owner uuid,p_hash text) RETURNS void
 LANGUAGE sql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s'
 AS $$ DELETE FROM public.user_fonts WHERE owner_id=p_owner AND sha256=p_hash; $$;
REVOKE ALL ON FUNCTION public.list_user_fonts(uuid),public.get_user_font(uuid,text),public.add_user_font(uuid,jsonb),public.remove_user_font(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_user_fonts(uuid),public.get_user_font(uuid,text),public.add_user_font(uuid,jsonb),public.remove_user_font(uuid,text) TO service_role;
COMMIT;
NOTIFY pgrst, 'reload schema';
