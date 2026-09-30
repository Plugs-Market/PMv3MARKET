-- 4.110.0 — lecture seule des objets du schéma public : index, règles d'accès, fonctions, déclencheurs, RLS.
CREATE OR REPLACE FUNCTION public.kit_schema_objects()
RETURNS TABLE(kind text, table_name text, name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT 'index'::text, t.relname::text, i.relname::text
  FROM pg_index x
  JOIN pg_class i ON i.oid = x.indexrelid
  JOIN pg_class t ON t.oid = x.indrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace AND n.nspname = 'public'
  UNION ALL
  SELECT 'policy', p.tablename::text, p.policyname::text FROM pg_policies p WHERE p.schemaname = 'public'
  UNION ALL
  SELECT 'function', NULL, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
  WHERE p.prokind IN ('f','p')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  UNION ALL
  SELECT 'trigger', c.relname::text, tg.tgname::text
  FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
  WHERE NOT tg.tgisinternal
  UNION ALL
  SELECT 'rls', c.relname::text, c.relname::text
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
  WHERE c.relkind IN ('r','p') AND c.relrowsecurity;
$$;

REVOKE ALL ON FUNCTION public.kit_schema_objects() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.kit_schema_objects() FROM anon;
REVOKE ALL ON FUNCTION public.kit_schema_objects() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.kit_schema_objects() TO service_role;