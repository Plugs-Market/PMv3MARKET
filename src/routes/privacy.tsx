import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/privacy")({
  head: (ctx) =>
    pageMeta(ctx,
      "Politique de confidentialité",
      "Comment vos données sont collectées, chiffrées et protégées, et quels sont vos droits sur {site}.",
    ),
  component: () => <ThemePage path="/privacy" />,
});
