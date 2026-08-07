import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/")({
  head: () =>
    pageMeta(
      "PLUGS MARKET — Boutique en ligne",
      "Parcourez le catalogue PLUGS MARKET : produits, promotions, avis vérifiés et commande sécurisée.",
    ),
  component: () => <ThemePage path="/" />,
});
