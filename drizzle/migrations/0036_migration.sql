CREATE TABLE IF NOT EXISTS public.automation_leases (
  name text PRIMARY KEY,
  locked_until timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.automation_leases TO service_role;
ALTER TABLE public.automation_leases ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='automation_leases' AND policyname='deny all automation_leases') THEN
    CREATE POLICY "deny all automation_leases" ON public.automation_leases AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.automation_lease_claim(p_name text, p_seconds integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_ok boolean;
BEGIN
  INSERT INTO public.automation_leases(name, locked_until, updated_at)
  VALUES (p_name, now() + make_interval(secs => greatest(1, least(p_seconds, 600))), now())
  ON CONFLICT (name) DO UPDATE
    SET locked_until = EXCLUDED.locked_until, updated_at = now()
    WHERE public.automation_leases.locked_until <= now()
  RETURNING true INTO v_ok;
  RETURN coalesce(v_ok, false);
END $$;

CREATE OR REPLACE FUNCTION public.automation_lease_release(p_name text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.automation_leases SET locked_until = now(), updated_at = now() WHERE name = p_name;
$$;
REVOKE ALL ON FUNCTION public.automation_lease_claim(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.automation_lease_release(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.automation_lease_claim(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.automation_lease_release(text) TO service_role;