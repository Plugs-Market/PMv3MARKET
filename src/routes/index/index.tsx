import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/index/")({
  head: () =>
    pageMeta(
      "Accueil — PLUGS MARKET",
      "La page d'accueil PLUGS MARKET : nouveautés, meilleures ventes, derniers avis et articles du blog.",
    ),
  component: () => <ThemePage path="/index" />,
});
