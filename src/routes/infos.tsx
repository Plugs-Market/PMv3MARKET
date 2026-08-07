import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/infos")({
  head: () =>
    pageMeta(
      "Infos & FAQ — PLUGS MARKET",
      "Toutes les informations utiles : livraison, paiements, contact et réponses aux questions fréquentes.",
    ),
  component: () => <ThemePage path="/infos" />,
});
