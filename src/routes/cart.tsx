import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/cart")({
  head: () =>
    pageMeta(
      "Panier — PLUGS MARKET",
      "Vérifiez vos articles, choisissez votre mode d'envoi et validez votre commande en toute sécurité.",
    ),
  component: () => <ThemePage path="/cart" />,
});
