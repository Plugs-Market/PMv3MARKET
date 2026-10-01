import RocketPage from "@/pages/RocketPage";
import ShapesNav from "./ShapesNav";
import "./home-shapes.css";

/** Jeu Rocket du thème Bulles : même fonctionnement, habillage Bulles. */
export default function RocketShapes() {
  return (
    <div className="hs-root hs-cart hs-rocket bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />
      <div className="hs-cart-inner">
        <RocketPage />
      </div>
      <ShapesNav />
    </div>
  );
}
