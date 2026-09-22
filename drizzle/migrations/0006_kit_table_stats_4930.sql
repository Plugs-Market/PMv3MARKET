-- Kit 4.93.0 — Inventaire des tables en UNE seule requête d'agrégat.
-- Remplace les count(*) table par table. Lecture seule, aucune donnée métier modifiée.

CREATE OR REPLACE FUNCTION public.kit_table_stats()
RETURNS TABLE (table_name text, row_estimate bigint, total_bytes bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    c.relname::text AS table_name,
    GREATEST(COALESCE(s.n_live_tup, c.reltuples::bigint), 0)::bigint AS row_estimate,
    pg_total_relation_size(c.oid)::bigint AS total_bytes
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
  WHERE n.nspname = 'public'
    AND c.relkind = 'r';
$$;

REVOKE ALL ON FUNCTION public.kit_table_stats() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.kit_table_stats() FROM anon;
REVOKE ALL ON FUNCTION public.kit_table_stats() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.kit_table_stats() TO service_role;

NOTIFY pgrst, 'reload schema';