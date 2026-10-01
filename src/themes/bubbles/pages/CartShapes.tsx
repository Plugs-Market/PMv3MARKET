import { useLocation } from "@/lib/router-compat";
import CartPage from "@/pages/CartPage";
import ShapesNav from "./ShapesNav";
import "./home-shapes.css";

/** Panier du thème Bulles : même logique que le panier actuel, habillage Bulles. */
export default function CartShapes() {
  const preview = useLocation().pathname === "/panier-v2";
  return (
    <div className="hs-root hs-cart bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />
      <div className="hs-cart-inner">
        <CartPage hideBottomNav browseHref={preview ? "/boutique-v2?category=__all__" : "/?category=__all__"} />
      </div>
      <ShapesNav />
    </div>
  );
}
