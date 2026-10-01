import { createFileRoute } from "@tanstack/react-router";
import BlogPostShapes from "@/themes/bubbles/pages/BlogPostShapes";

// Aperçu d'édition du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/blog-v2/p/$slug")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Article" },
      { name: "description", content: "Aperçu d'édition du blog du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Article" },
      { property: "og:description", content: "Aperçu d'édition du blog du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BlogPostShapes,
});
