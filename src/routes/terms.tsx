import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/terms")({
  head: () =>
    pageMeta(
      "Conditions générales d'utilisation — PLUGS MARKET",
      "Les règles d'utilisation du service, les obligations des membres et le cadre des commandes sur PLUGS MARKET.",
    ),
  component: () => <ThemePage path="/terms" />,
});
