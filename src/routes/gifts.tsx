import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/gifts")({
  head: (ctx) =>
    pageMeta(ctx,
      "Cadeaux & récompenses",
      "Découvrez les cadeaux disponibles et échangez vos points fidélité contre des récompenses.",
    ),
  component: () => <ThemePage path="/gifts" />,
});
