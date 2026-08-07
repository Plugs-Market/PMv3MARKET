import { createFileRoute } from "@tanstack/react-router";
import { ThemePage } from "@/themes/ThemePage";
import { pageMeta } from "@/lib/routeMeta";

export const Route = createFileRoute("/blog/")({
  head: () =>
    pageMeta(
      "Blog & guides — PLUGS MARKET",
      "Guides d'utilisation, annonces et articles sur la boutique, la sécurité et les nouveautés PLUGS MARKET.",
    ),
  component: () => <ThemePage path="/blog" />,
});
