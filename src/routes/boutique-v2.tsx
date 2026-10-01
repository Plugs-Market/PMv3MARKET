import { createFileRoute } from "@tanstack/react-router";
import ProductsShapes from "@/themes/bubbles/pages/ProductsShapes";

// Aperçu d'édition du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/boutique-v2")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Produits" },
      { name: "description", content: "Aperçu d'édition de la page Produits du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Produits" },
      { property: "og:description", content: "Aperçu d'édition de la page Produits du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProductsShapes,
});
