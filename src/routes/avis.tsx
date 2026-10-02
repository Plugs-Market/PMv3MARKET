import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/avis")({
  head: () =>
    pageMeta(
      "Avis clients — PMv2 MARKET",
      "Les avis et notes laissés par nos clients sur les produits de la boutique.",
    ),
  component: () => <ThemePage path="/avis" />,
});
