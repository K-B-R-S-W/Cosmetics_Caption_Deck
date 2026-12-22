-- SMART STYLES: saved designs, a shared Gemini call limit, and word timing data removed on project delete. Applied 2026-12-22.
-- The app works without it: saved designs fall back to the browser, and the limit to each server's memory.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.saved_designs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
 design jsonb NOT NULL CHECK (jsonb_typeof(design) = 'object' AND pg_column_size(design) <= 65536),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (owner_id, name)
);
ALTER TABLE public.saved_designs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.saved_designs FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE public.smart_style_calls (
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 called_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX smart_style_calls_owner_time ON public.smart_style_calls (owner_id, called_at);
ALTER TABLE public.smart_style_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.smart_style_calls FROM PUBLIC, anon, authenticated, service_role;

-- All access goes through these owner-scoped functions, called by the server only.
CREATE FUNCTION public.list_saved_designs(p_owner uuid) RETURNS SETOF public.saved_designs
 LANGUAGE sql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s'
 AS $$ SELECT * FROM public.saved_designs WHERE owner_id = p_owner ORDER BY updated_at DESC; $$;

CREATE FUNCTION public.save_design(p_owner uuid, p_name text, p_design jsonb) RETURNS SETOF public.saved_designs
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
BEGIN
 PERFORM 1 FROM public.profiles WHERE id = p_owner FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'DESIGN_UNAVAILABLE'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.saved_designs WHERE owner_id = p_owner AND name = p_name)
    AND (SELECT pg_catalog.count(*) FROM public.saved_designs WHERE owner_id = p_owner) >= 50 THEN
  RAISE EXCEPTION 'DESIGN_LIMIT';
 END IF;
 -- Saving under a name that exists replaces that design.
 RETURN QUERY INSERT INTO public.saved_designs (owner_id, name, design) VALUES (p_owner, p_name, p_design)
  ON CONFLICT (owner_id, name) DO UPDATE SET design = EXCLUDED.design, updated_at = now()
  RETURNING *;
END; $$;

CREATE FUNCTION public.delete_saved_design(p_owner uuid, p_id uuid) RETURNS void
 LANGUAGE sql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s'
 AS $$ DELETE FROM public.saved_designs WHERE owner_id = p_owner AND id = p_id; $$;

-- True and counted when the person has made fewer than p_max calls in the last p_window seconds.
CREATE FUNCTION public.take_smart_style_call(p_owner uuid, p_max integer, p_window integer) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
BEGIN
 IF p_max < 1 OR p_max > 1000 OR p_window < 1 OR p_window > 86400 THEN RAISE EXCEPTION 'LIMIT_INVALID'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('smart_style_calls:' || p_owner::text, 0));
 DELETE FROM public.smart_style_calls WHERE owner_id = p_owner AND called_at < now() - pg_catalog.make_interval(secs => p_window);
 IF (SELECT pg_catalog.count(*) FROM public.smart_style_calls WHERE owner_id = p_owner) >= p_max THEN RETURN false; END IF;
 INSERT INTO public.smart_style_calls (owner_id) VALUES (p_owner);
 RETURN true;
END; $$;

-- When a project is deleted, the word timing jobs drop their copy of the caption words at once,
-- instead of keeping it until the project row is finally purged.
CREATE FUNCTION project_private.forget_alignment_words() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '5s' AS $$
BEGIN
 UPDATE public.alignment_jobs aj
  SET word_snapshot = '[]'::jsonb, result_words = NULL, metrics = NULL,
   status = CASE WHEN aj.status IN ('queued', 'claimed') THEN 'cancelled' ELSE aj.status END,
   completed_at = CASE WHEN aj.status IN ('queued', 'claimed') THEN pg_catalog.clock_timestamp() ELSE aj.completed_at END,
   updated_at = pg_catalog.clock_timestamp()
  WHERE aj.project_id = NEW.id;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION project_private.forget_alignment_words() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER projects_forget_alignment_words AFTER UPDATE OF deletion_requested_at ON public.projects
 FOR EACH ROW WHEN (OLD.deletion_requested_at IS NULL AND NEW.deletion_requested_at IS NOT NULL)
 EXECUTE FUNCTION project_private.forget_alignment_words();

REVOKE ALL ON FUNCTION public.list_saved_designs(uuid), public.save_design(uuid, text, jsonb), public.delete_saved_design(uuid, uuid),
 public.take_smart_style_call(uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_saved_designs(uuid), public.save_design(uuid, text, jsonb), public.delete_saved_design(uuid, uuid),
 public.take_smart_style_call(uuid, integer, integer) TO service_role;
COMMIT;
NOTIFY pgrst, 'reload schema';
