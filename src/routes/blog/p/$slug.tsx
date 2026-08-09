import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/blog/p/$slug")({
  head: () =>
    pageMeta(
      "Article du blog — PMv2 MARKET",
      "Lisez cet article du blog PMv2 MARKET : guides, annonces et conseils d'utilisation.",
    ),
  component: () => <ThemePage path="/blog/p/:slug" />,
});
