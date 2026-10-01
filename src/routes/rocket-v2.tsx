import { createFileRoute } from "@tanstack/react-router";
import RocketShapes from "@/themes/bubbles/pages/RocketShapes";

// Aperçu d'édition du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/rocket-v2")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Rocket" },
      { name: "description", content: "Aperçu d'édition de le jeu Rocket du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Rocket" },
      { property: "og:description", content: "Aperçu d'édition de le jeu Rocket du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RocketShapes,
});
