import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { privateMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/discord-verify/$token")({
  head: (ctx) =>
    privateMeta(ctx,
      "Vérification Discord",
      "Validation de votre compte Discord pour la communauté {site}.",
    ),
  component: () => <ThemePage path="/discord-verify/:token" />,
});
