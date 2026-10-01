import { createFileRoute } from "@tanstack/react-router";
import HomeShapes from "@/themes/bubbles/pages/HomeShapes";

// Aperçu d'édition du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/accueil-v2")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Accueil" },
      { name: "description", content: "Aperçu d'édition de l'accueil du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Accueil" },
      { property: "og:description", content: "Aperçu d'édition de l'accueil du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HomeShapes,
});
