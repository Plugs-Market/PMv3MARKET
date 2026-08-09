import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/")({
  head: () =>
    pageMeta(
      "PMv2 MARKET — Boutique en ligne",
      "Parcourez le catalogue PMv2 MARKET : produits, promotions, avis vérifiés et commande sécurisée.",
    ),
  component: () => <ThemePage path="/" />,
});
