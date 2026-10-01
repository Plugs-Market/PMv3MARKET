import { createFileRoute } from "@tanstack/react-router";
import LotteriesShapes from "@/themes/bubbles/pages/LotteriesShapes";

// Aperçu d'édition du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/loteries-v2")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Loteries" },
      { name: "description", content: "Aperçu d'édition de la page Loteries du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Loteries" },
      { property: "og:description", content: "Aperçu d'édition de la page Loteries du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LotteriesShapes,
});
