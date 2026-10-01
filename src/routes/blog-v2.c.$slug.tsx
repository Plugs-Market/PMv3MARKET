import { createFileRoute, redirect } from "@tanstack/react-router";
import { legacyPreviewTarget } from "@/themes/preview";

// Ancienne adresse d'aperçu : redirige vers l'adresse normale en mode aperçu Bulles.
export const Route = createFileRoute("/blog-v2/c/$slug")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: legacyPreviewTarget(location.pathname, location.searchStr), replace: true });
  },
});
