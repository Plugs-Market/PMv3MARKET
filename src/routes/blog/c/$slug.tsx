import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/blog/c/$slug")({
  head: () =>
    pageMeta(
      "Catégorie du blog — PLUGS MARKET",
      "Tous les articles et guides de cette catégorie du blog PLUGS MARKET.",
    ),
  component: () => <ThemePage path="/blog/c/:slug" />,
});
