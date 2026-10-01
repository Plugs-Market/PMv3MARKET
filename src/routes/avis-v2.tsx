import { createFileRoute, redirect } from "@tanstack/react-router";

// Ancienne adresse d'aperçu : le thème Bulles s'affiche maintenant sur les adresses normales.
export const Route = createFileRoute("/avis-v2")({
  beforeLoad: () => {
    throw redirect({ href: "/?tab=reviews", statusCode: 301 });
  },
});
