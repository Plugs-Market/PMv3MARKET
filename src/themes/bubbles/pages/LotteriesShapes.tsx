import LotteriesPage from "@/pages/LotteriesPage";
import ShapesNav from "./ShapesNav";
import "./home-shapes.css";

/** Page Loteries du thème Bulles : même fonctionnement, habillage Bulles. */
export default function LotteriesShapes() {
  return (
    <div className="hs-root hs-cart hs-lottery bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />
      <div className="hs-cart-inner">
        <LotteriesPage />
      </div>
      <ShapesNav />
    </div>
  );
}
