import { createFileRoute } from "@tanstack/react-router";
import InfosShapes from "@/themes/bubbles/pages/InfosShapes";

// Aperçu d'édition du thème Bulles, accessible même si Neon est le thème choisi.
export const Route = createFileRoute("/infos-v2")({
  head: () => ({
    meta: [
      { title: "Aperçu thème Bulles — Infos" },
      { name: "description", content: "Aperçu d'édition de la page Infos du thème Bulles." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Aperçu thème Bulles — Infos" },
      { property: "og:description", content: "Aperçu d'édition de la page Infos du thème Bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: InfosShapes,
});
