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
    try {
      const persister = createSyncStoragePersister({
        storage: window.localStorage,
        key: "pm_query_cache_v1",
        throttleTime: 1000,
      });
      const [unsubscribe] = persistQueryClient({
        queryClient,
        persister,
        maxAge: 24 * 60 * 60 * 1000,
        dehydrateOptions: {
          shouldDehydrateQuery: (query) =>
            query.state.status === "success" && query.queryKey?.[0] === "public",
        },
      });
      dispose = unsubscribe;
    } catch {
      /* localStorage indisponible (mode privé) : on continue sans persistance */
    }
    return () => dispose?.();
  }, [queryClient]);

  return null;
}
