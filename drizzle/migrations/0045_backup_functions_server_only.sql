-- Sécurité : les fonctions de la file de sauvegarde (SECURITY DEFINER) étaient
-- exécutables avec la clé publique (anon). Seul le serveur (service_role) les appelle.
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'backup\_%'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
