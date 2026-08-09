import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/blog/")({
  head: () =>
    pageMeta(
      "Blog & guides — PMv2 MARKET",
      "Guides d'utilisation, annonces et articles sur la boutique, la sécurité et les nouveautés PMv2 MARKET.",
    ),
  component: () => <ThemePage path="/blog" />,
});
