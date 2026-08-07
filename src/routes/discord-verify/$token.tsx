import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { privateMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/discord-verify/$token")({
  head: () =>
    privateMeta(
      "Vérification Discord — PLUGS MARKET",
      "Validation de votre compte Discord pour la communauté PLUGS MARKET.",
    ),
  component: () => <ThemePage path="/discord-verify/:token" />,
});
