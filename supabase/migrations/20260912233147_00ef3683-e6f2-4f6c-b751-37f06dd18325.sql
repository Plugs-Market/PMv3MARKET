ALTER TABLE public.backup_history
  ADD COLUMN IF NOT EXISTS media_uploaded integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS media_pending integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS summary jsonb;

CREATE OR REPLACE FUNCTION public.list_public_tables()
RETURNS TABLE(table_name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.relname::text
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
  ORDER BY 1
$$;

REVOKE ALL ON FUNCTION public.list_public_tables() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_public_tables() TO service_role;