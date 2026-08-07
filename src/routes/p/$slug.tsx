import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/p/$slug")({
  head: () =>
    pageMeta(
      "Page — PLUGS MARKET",
      "Page personnalisée de la boutique PLUGS MARKET.",
    ),
  component: () => <ThemePage path="/p/:slug" />,
});
