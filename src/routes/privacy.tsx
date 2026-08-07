import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/privacy")({
  head: () =>
    pageMeta(
      "Politique de confidentialité — PLUGS MARKET",
      "Comment vos données sont collectées, chiffrées et protégées, et quels sont vos droits sur PLUGS MARKET.",
    ),
  component: () => <ThemePage path="/privacy" />,
});
