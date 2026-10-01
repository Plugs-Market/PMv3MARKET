import { createFileRoute } from "@tanstack/react-router";
import ReviewsShapes from "@/components/home-v2/ReviewsShapes";

export const Route = createFileRoute("/avis-v2")({
  head: () => ({
    meta: [
      { title: "Avis clients en bulles — PMv2 MARKET" },
      { name: "description", content: "Aperçu de la page des avis clients PMv2 MARKET en style bulles." },
      { property: "og:title", content: "Avis clients en bulles — PMv2 MARKET" },
      { property: "og:description", content: "Aperçu de la page des avis clients PMv2 MARKET en style bulles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: ReviewsShapes,
});
