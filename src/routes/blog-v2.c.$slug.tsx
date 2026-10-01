import { createFileRoute } from "@tanstack/react-router";
import BlogCategoryShapes from "@/themes/bubbles/pages/BlogCategoryShapes";

// Aperçu d'édition du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/blog-v2/c/$slug")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Catégorie du blog" },
      { name: "description", content: "Aperçu d'édition du blog du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Catégorie du blog" },
      { property: "og:description", content: "Aperçu d'édition du blog du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BlogCategoryShapes,
});
