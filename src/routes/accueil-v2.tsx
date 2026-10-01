import { createFileRoute } from "@tanstack/react-router";
import HomeShapes from "@/components/home-v2/HomeShapes";

export const Route = createFileRoute("/accueil-v2")({
  head: () => ({
    meta: [
      { title: "Aperçu accueil formes CSS — PMv2 MARKET" },
      { name: "description", content: "Proposition de nouvel accueil PMv2 MARKET dessiné avec des formes CSS." },
      { property: "og:title", content: "Aperçu accueil formes CSS — PMv2 MARKET" },
      { property: "og:description", content: "Proposition de nouvel accueil PMv2 MARKET dessiné avec des formes CSS." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: HomeShapes,
});
