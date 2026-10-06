import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/product/$id")({
  head: (ctx) =>
    pageMeta(ctx,
      "Fiche produit",
      "Détails du produit : déclinaisons, tarifs, photos et avis vérifiés des membres.",
    ),
  component: () => <ThemePage path="/product/:id" />,
});
