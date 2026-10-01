import { createFileRoute } from "@tanstack/react-router";
import CartShapes from "@/themes/bubbles/pages/CartShapes";

// Aperçu d'édition du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/panier-v2")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Panier" },
      { name: "description", content: "Aperçu d'édition du panier du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Panier" },
      { property: "og:description", content: "Aperçu d'édition du panier du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CartShapes,
});
