import { useLocation } from "@/lib/router-compat";
import ProductPage from "@/pages/ProductPage";
import ShapesNav from "./ShapesNav";
import "./home-shapes.css";

/** Fiche produit du thème Bulles : même logique que la fiche actuelle, habillage Bulles. */
export default function ProductShapes() {
  const preview = useLocation().pathname.startsWith("/produit-v2/");
  return (
    <div className="hs-root hs-cart hs-product bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />
      <div className="hs-cart-inner">
        <ProductPage hideBottomNav hideScrollTop cartHref={preview ? "/panier-v2" : "/cart"} />
      </div>
      <ShapesNav />
    </div>
  );
}
