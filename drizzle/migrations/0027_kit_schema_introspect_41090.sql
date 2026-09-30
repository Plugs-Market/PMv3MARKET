-- 4.109.0 — lecture seule de la structure réelle (tables + colonnes du schéma public).
CREATE OR REPLACE FUNCTION public.kit_schema_columns()
RETURNS TABLE(table_name text, column_name text, data_type text, udt_name text, is_nullable boolean, column_default text, ordinal integer, is_pk boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT c.table_name::text, c.column_name::text, c.data_type::text, c.udt_name::text,
         (c.is_nullable = 'YES'), c.column_default::text, c.ordinal_position::int,
         EXISTS (
           SELECT 1 FROM information_schema.table_constraints tc
           JOIN information_schema.key_column_usage k
             ON k.constraint_name = tc.constraint_name AND k.table_schema = tc.table_schema AND k.table_name = tc.table_name
           WHERE tc.table_schema = 'public' AND tc.table_name = c.table_name
             AND tc.constraint_type = 'PRIMARY KEY' AND k.column_name = c.column_name
         )
  FROM information_schema.columns c
  JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
  WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
  ORDER BY c.table_name, c.ordinal_position;
$$;

REVOKE ALL ON FUNCTION public.kit_schema_columns() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.kit_schema_columns() FROM anon;
REVOKE ALL ON FUNCTION public.kit_schema_columns() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.kit_schema_columns() TO service_role;