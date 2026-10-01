import { lazy, Suspense } from "react";
import { useLocation } from "@/lib/router-compat";
import HomeShapes from "./HomeShapes";
import ReviewsShapes from "./ReviewsShapes";
import ProductsShapes from "./ProductsShapes";

const NeonIndex = lazy(() => import("@/pages/Index"));

/** Accueil du thème Bulles : mêmes adresses que l'accueil actuel (/?tab=...). */
export default function BubblesIndex() {
  const location = useLocation();
  const params = new URLSearchParams(location.search.replace(/^\?+/, ""));
  const tab = params.get("tab");
  // Un lien vers une catégorie s'ouvre dans la boutique actuelle.
  if (params.get("category")) return <ProductsShapes />;
  if (tab === "faq" || tab === "contact") {
    return (
      <Suspense fallback={null}>
        <NeonIndex />
      </Suspense>
    );
  }
  if (tab === "reviews") return <ReviewsShapes />;
  return <HomeShapes />;
}
