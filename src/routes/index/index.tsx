import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { privateMeta } from "@/lib/routeMeta";

/**
 * Alias historique de la page d'accueil (`/index`).
 * Contenu identique à "/" : exclu de l'indexation pour éviter le duplicate content.
 */
export const Route = createFileRoute("/index/")({
  head: () =>
    privateMeta(
      "Accueil — PLUGS MARKET",
      "La page d'accueil PLUGS MARKET : nouveautés, meilleures ventes, derniers avis et articles du blog.",
    ),
  component: () => <ThemePage path="/index" />,
});

