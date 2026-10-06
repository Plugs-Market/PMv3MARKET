import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/terms")({
  head: (ctx) =>
    pageMeta(ctx,
      "Conditions générales d'utilisation",
      "Les règles d'utilisation du service, les obligations des membres et le cadre des commandes sur {site}.",
    ),
  component: () => <ThemePage path="/terms" />,
});
