import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/blog/c/$slug")({
  head: (ctx) =>
    pageMeta(ctx,
      "Catégorie du blog",
      "Tous les articles et guides de cette catégorie du blog {site}.",
    ),
  component: () => <ThemePage path="/blog/c/:slug" />,
});
