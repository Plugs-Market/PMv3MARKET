import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Alias historique de la page d'accueil (`/index`).
 * Redirection permanente vers "/" : une seule route de contenu pour l'accueil,
 * pas de duplicate content ni de second rendu SSR.
 */
export const Route = createFileRoute("/index/")({
  beforeLoad: () => {
    throw redirect({ to: "/", statusCode: 301 });
  },
});
