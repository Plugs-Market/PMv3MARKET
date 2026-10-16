import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { routeTree } from "./routeTree.gen";
import NotFound from "@/pages/NotFound";
import { DefaultRouteError } from "@/components/DefaultRouteError";


export const getRouter = () => {
  // Un QueryClient par requête (jamais de singleton module : fuite de données en SSR).
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Les données restent fraîches 1 min : les retours en arrière et les
        // remontages de composants ne relancent plus d'appel serveur.
        staleTime: 60_000,
        gcTime: 10 * 60_000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        retry: 1,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 30_000,
    defaultErrorComponent: DefaultRouteError,
    defaultNotFoundComponent: () => <NotFound />,
  });

  // Transmet au navigateur les données déjà préparées par le serveur (aucun second téléchargement).
  setupRouterSsrQueryIntegration({ router, queryClient, wrapQueryClient: false });

  return router;
};
