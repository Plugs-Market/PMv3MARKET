import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/lotteries")({
  head: () =>
    pageMeta(
      "Loteries — concours de la boutique — PMv2 MARKET",
      "Participez aux concours de la boutique : dépensez vos points en tickets, grimpez au classement et tentez de gagner les lots mis en jeu.",
    ),
  component: () => <ThemePage path="/lotteries" />,
});
