import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/gifts")({
  head: () =>
    pageMeta(
      "Cadeaux & récompenses — PLUGS MARKET",
      "Découvrez les cadeaux disponibles et échangez vos points fidélité contre des récompenses.",
    ),
  component: () => <ThemePage path="/gifts" />,
});
