import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/p/$slug")({
  head: () =>
    pageMeta(
      "Page — PMv2 MARKET",
      "Page personnalisée de la boutique PMv2 MARKET.",
    ),
  component: () => <ThemePage path="/p/:slug" />,
});
