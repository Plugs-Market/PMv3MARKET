import InfosPage from "@/pages/InfosPage";
import ShapesNav from "./ShapesNav";
import "./home-shapes.css";

/** Page Infos du thème Bulles : même contenu (FAQ, liens), habillage Bulles. */
export default function InfosShapes() {
  return (
    <div className="hs-root hs-cart hs-infos bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />
      <div className="hs-cart-inner">
        <InfosPage bubbles />
      </div>
      <ShapesNav />
    </div>
  );
}
