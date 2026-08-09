import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { privateMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/discord-verify/$token")({
  head: () =>
    privateMeta(
      "Vérification Discord — PMv2 MARKET",
      "Validation de votre compte Discord pour la communauté PMv2 MARKET.",
    ),
  component: () => <ThemePage path="/discord-verify/:token" />,
});
