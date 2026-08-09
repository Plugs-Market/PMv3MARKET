/**
 * Bloc SQL d'amorçage du moteur de migrations embarqué.
 *
 * À coller UNE SEULE FOIS par projet (source ou remix) dans Lovable Cloud
 * (Database → Migrations). Il crée :
 *   - la table de suivi `schema_migrations`
 *   - la fonction d'exécution `exec_migration_sql`, réservée au rôle serveur.
 *
 * Aucun accès n'est donné aux visiteurs ni aux comptes connectés : seule la clé
 * serveur de l'application (service_role) peut appeler la fonction, et celle-ci
 * n'est jamais alimentée par une entrée HTTP — uniquement par les fichiers
 * `supabase/migrations/*.sql` embarqués dans le build.
 */
export const MIGRATIONS_BOOTSTRAP_SQL = `-- ============================================================
-- Moteur de migrations embarqué — à exécuter UNE SEULE FOIS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.schema_migrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename text NOT NULL UNIQUE,
  checksum text NOT NULL,
  status text NOT NULL DEFAULT 'applied',
  error text,
  duration_ms integer,
  applied_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.schema_migrations FROM PUBLIC;
REVOKE ALL ON public.schema_migrations FROM anon, authenticated;
GRANT ALL ON public.schema_migrations TO service_role;

ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;

DO $policy$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'schema_migrations'
      AND policyname = 'schema_migrations_deny_all'
  ) THEN
    CREATE POLICY schema_migrations_deny_all
      ON public.schema_migrations
      AS RESTRICTIVE
      FOR ALL
      TO public
      USING (false)
      WITH CHECK (false);
  END IF;
END
$policy$;

CREATE OR REPLACE FUNCTION public.exec_migration_sql(p_sql text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  EXECUTE p_sql;
END;
$fn$;

REVOKE ALL ON FUNCTION public.exec_migration_sql(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.exec_migration_sql(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.exec_migration_sql(text) TO service_role;
`;
