CREATE TABLE IF NOT EXISTS public.schema_migrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename text NOT NULL,
  checksum text,
  status text NOT NULL DEFAULT 'pending',
  error text,
  duration_ms integer,
  applied_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.schema_migrations TO service_role;
ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS filename text;
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS checksum text;
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS error text;
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS duration_ms integer;
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS applied_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS schema_migrations_filename_idx
  ON public.schema_migrations(filename);

CREATE OR REPLACE FUNCTION public.exec_migration_sql(p_sql text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_sql IS NULL OR btrim(p_sql) = '' THEN
    RAISE EXCEPTION 'Instruction SQL vide';
  END IF;
  EXECUTE p_sql;
END;
$$;

REVOKE ALL ON FUNCTION public.exec_migration_sql(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.exec_migration_sql(text) FROM anon;
REVOKE ALL ON FUNCTION public.exec_migration_sql(text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.exec_migration_sql(text) TO service_role;

CREATE TABLE IF NOT EXISTS public.kit_schema_locks (
  filename text PRIMARY KEY,
  owner_token uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  lock_expires_at timestamptz NOT NULL
);

GRANT ALL ON public.kit_schema_locks TO service_role;
ALTER TABLE public.kit_schema_locks ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.kit_claim_schema_file(
  p_filename text,
  p_owner_token uuid,
  p_lease_seconds integer DEFAULT 120
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  claimed boolean := false;
BEGIN
  INSERT INTO public.kit_schema_locks(filename, owner_token, started_at, updated_at, lock_expires_at)
  VALUES (
    p_filename,
    p_owner_token,
    now(),
    now(),
    now() + make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 120), 600)))
  )
  ON CONFLICT (filename) DO UPDATE
  SET owner_token = EXCLUDED.owner_token,
      started_at = CASE
        WHEN public.kit_schema_locks.owner_token = EXCLUDED.owner_token
          THEN public.kit_schema_locks.started_at
        ELSE now()
      END,
      updated_at = now(),
      lock_expires_at = EXCLUDED.lock_expires_at
  WHERE public.kit_schema_locks.owner_token = EXCLUDED.owner_token
     OR public.kit_schema_locks.lock_expires_at < now();

  GET DIAGNOSTICS claimed = ROW_COUNT;
  RETURN claimed;
END;
$$;

CREATE OR REPLACE FUNCTION public.kit_release_schema_file(
  p_filename text,
  p_owner_token uuid
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  DELETE FROM public.kit_schema_locks
  WHERE filename = p_filename
    AND owner_token = p_owner_token;
$$;

REVOKE ALL ON FUNCTION public.kit_claim_schema_file(text, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.kit_claim_schema_file(text, uuid, integer) FROM anon;
REVOKE ALL ON FUNCTION public.kit_claim_schema_file(text, uuid, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.kit_claim_schema_file(text, uuid, integer) TO service_role;

REVOKE ALL ON FUNCTION public.kit_release_schema_file(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.kit_release_schema_file(text, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.kit_release_schema_file(text, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.kit_release_schema_file(text, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';