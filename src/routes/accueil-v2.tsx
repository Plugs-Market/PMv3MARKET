import { createFileRoute, redirect } from "@tanstack/react-router";

// Ancienne adresse d'aperçu : le thème Bulles s'affiche maintenant sur les adresses normales.
export const Route = createFileRoute("/accueil-v2")({
  beforeLoad: () => {
    throw redirect({ href: "/", statusCode: 301 });
  },
});
