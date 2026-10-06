import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/p/$slug")({
  head: (ctx) =>
    pageMeta(ctx,
      "Page",
      "Page personnalisée de la boutique {site}.",
    ),
  component: () => <ThemePage path="/p/:slug" />,
});
