import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/blog/")({
  head: (ctx) =>
    pageMeta(ctx,
      "Blog & guides",
      "Guides d'utilisation, annonces et articles sur la boutique, la sécurité et les nouveautés {site}.",
    ),
  component: () => <ThemePage path="/blog" />,
});
