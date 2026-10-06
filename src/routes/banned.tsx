import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { privateMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/banned")({
  head: (ctx) =>
    privateMeta(ctx,
      "Accès suspendu",
      "Votre accès à la boutique est actuellement suspendu.",
    ),
  component: () => <ThemePage path="/banned" />,
});
