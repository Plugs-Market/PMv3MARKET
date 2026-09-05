import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/games")({
  head: () =>
    pageMeta(
      "Mini-jeux — PMv2 MARKET",
      "Découvrez les mini-jeux de la boutique : jouez avec votre solde en euros et récupérez vos gains directement sur votre compte.",
    ),
  component: () => <ThemePage path="/games" />,
});
