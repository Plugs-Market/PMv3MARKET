import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/blog/c/$slug")({
  head: () =>
    pageMeta(
      "Catégorie du blog — PMv2 MARKET",
      "Tous les articles et guides de cette catégorie du blog PMv2 MARKET.",
    ),
  component: () => <ThemePage path="/blog/c/:slug" />,
});
