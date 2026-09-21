CREATE TABLE IF NOT EXISTS public.schema_migrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename text NOT NULL,
  checksum text,
  status text NOT NULL DEFAULT 'pending',
  error text,
  duration_ms integer,
  applied_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS filename text;
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS checksum text;
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS error text;
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS duration_ms integer;
ALTER TABLE public.schema_migrations ADD COLUMN IF NOT EXISTS applied_at timestamptz NOT NULL DEFAULT now();

GRANT ALL ON public.schema_migrations TO service_role;
ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS schema_migrations_filename_idx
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

NOTIFY pgrst, 'reload schema';