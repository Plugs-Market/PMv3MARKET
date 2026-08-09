import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { persistQueryClient } from "@tanstack/react-query-persist-client";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";


/**
 * Cache client persistant.
 *
 * Les lectures publiques (blog, avis, réglages du site…) sont sauvegardées dans
 * le localStorage : au rechargement de la page ou au retour sur l'app, elles
 * sont réaffichées instantanément sans nouvel appel serveur, puis rafraîchies
 * en arrière-plan uniquement si elles sont périmées.
 *
 * Rien de sensible n'est stocké : seules les clés préfixées "public" le sont.
 */
export default function QueryPersistence() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (typeof window === "undefined") return;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    // Import dynamique : `publicQueries` tire le client base de données
    // navigateur, il ne doit pas entrer dans le graphe SSR.
    void import("@/lib/publicQueries")
      .then(({ SITE_SETTINGS_MAX_AGE, watchSiteSettingsVersion }) => {
        if (cancelled) return;
        try {
          const persister = createSyncStoragePersister({
            storage: window.localStorage,
            key: "pm_query_cache_v1",
            throttleTime: 1000,
          });
          const [unsubscribe, restored] = persistQueryClient({
            queryClient,
            persister,
            maxAge: SITE_SETTINGS_MAX_AGE,
            dehydrateOptions: {
              shouldDehydrateQuery: (query) =>
                query.state.status === "success" && query.queryKey?.[0] === "public",
            },
          });
          if (cancelled) {
            unsubscribe();
            return;
          }
          dispose = unsubscribe;
          // Une fois le cache restauré, on vérifie la version des réglages du site
          // (via la requête de pré-boot déjà en vol) pour détecter une modification
          // faite depuis le panel admin.
          void restored.then(() => watchSiteSettingsVersion(queryClient));
        } catch {
          /* localStorage indisponible (mode privé) : on continue sans persistance */
        }
      })
      .catch(() => { /* persistance optionnelle */ });
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [queryClient]);


  return null;
}
