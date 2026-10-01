import GiftsPage from "@/pages/GiftsPage";
import ShapesNav from "./ShapesNav";
import ScrollTopBubble from "./ScrollTopBubble";
import "./home-shapes.css";

/** Page Gifts du thème Bulles : même contenu, habillage Bulles. */
export default function GiftsShapes() {
  return (
    <div className="hs-root hs-cart hs-gifts bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />
      <div className="hs-cart-inner">
        <GiftsPage />
      </div>
      <ShapesNav />
    </div>
  );
}
