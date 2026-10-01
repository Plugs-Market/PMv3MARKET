import { createFileRoute } from "@tanstack/react-router";
import ProfileShapes from "@/themes/bubbles/pages/ProfileShapes";

// Aperçu d'édition du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/profil-v2")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Profil" },
      { name: "description", content: "Aperçu d'édition de la page Profil du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Profil" },
      { property: "og:description", content: "Aperçu d'édition de la page Profil du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProfileShapes,
});
