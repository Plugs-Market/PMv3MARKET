-- Fiabilisation de la synchronisation du schéma du kit :
-- 1) le registre de l'installateur VPS (_pmv2_shop_migrations) n'est
--    accessible qu'au serveur (il était lisible et modifiable par l'API
--    publique, RLS désactivée) ;
-- 2) les anciennes fonctions de verrou à 1/2 arguments, créées par
--    l'installateur et incompatibles avec la table kit_schema_locks actuelle,
--    sont retirées (le kit utilise kit_claim_schema_file(text,uuid,integer)
--    et kit_release_schema_file(text,uuid)) ;
-- 3) les lignes inscrites par l'ancien installateur sous le nom nu du fichier
--    (« 0011_… » au lieu de « kit_0011_… ») ne sont lues par personne : elles
--    sont retirées, l'installateur inscrit désormais le nom attendu.

DO $$
BEGIN
  IF to_regclass('public._pmv2_shop_migrations') IS NOT NULL THEN
    REVOKE ALL ON public._pmv2_shop_migrations FROM PUBLIC, anon, authenticated;
    GRANT ALL ON public._pmv2_shop_migrations TO service_role;
    ALTER TABLE public._pmv2_shop_migrations ENABLE ROW LEVEL SECURITY;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    DELETE FROM public.schema_migrations WHERE filename ~ '^[0-9]{4}_[a-z0-9_]+\.sql$';
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.kit_claim_schema_file(text, text);
DROP FUNCTION IF EXISTS public.kit_release_schema_file(text);

NOTIFY pgrst, 'reload schema';
