import { createFileRoute } from "@tanstack/react-router";
import ProductShapes from "@/themes/bubbles/pages/ProductShapes";

// Aperçu d'édition du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/produit-v2/$id")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Fiche produit" },
      { name: "description", content: "Aperçu d'édition de la fiche produit du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Fiche produit" },
      { property: "og:description", content: "Aperçu d'édition de la fiche produit du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProductShapes,
});
