import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/rocket")({
  head: () =>
    pageMeta(
      "Rocket — mini-jeu — PMv2 MARKET",
      "Misez votre solde boutique sur la fusée Rocket : encaissez avant l'explosion, en solo ou à plusieurs, avec un résultat vérifiable.",
    ),
  component: () => <ThemePage path="/rocket" />,
});
