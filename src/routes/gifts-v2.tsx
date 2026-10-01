import { createFileRoute } from "@tanstack/react-router";
import GiftsShapes from "@/themes/bubbles/pages/GiftsShapes";

// Aperçu d'édition du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/gifts-v2")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Gifts" },
      { name: "description", content: "Aperçu d'édition de la page Gifts du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Gifts" },
      { property: "og:description", content: "Aperçu d'édition de la page Gifts du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GiftsShapes,
});
