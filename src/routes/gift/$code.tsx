import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { privateMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/gift/$code")({
  head: (ctx) =>
    privateMeta(ctx,
      "Cadeau de points",
      "Récupérez les points offerts dans le chat Telegram de la boutique.",
    ),
  component: () => <ThemePage path="/gift/:code" />,
});
