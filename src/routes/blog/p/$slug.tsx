import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/blog/p/$slug")({
  head: (ctx) =>
    pageMeta(ctx,
      "Article du blog",
      "Lisez cet article du blog {site} : guides, annonces et conseils d'utilisation.",
    ),
  component: () => <ThemePage path="/blog/p/:slug" />,
});
