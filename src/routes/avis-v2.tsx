import { createFileRoute } from "@tanstack/react-router";
import ReviewsShapes from "@/themes/bubbles/pages/ReviewsShapes";

// Aperçu d'édition de la page Avis du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/avis-v2")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Avis clients" },
      { name: "description", content: "Aperçu d'édition de la page Avis du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Avis clients" },
      { property: "og:description", content: "Aperçu d'édition de la page Avis du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReviewsShapes,
});
