import { useEffect } from "react";
import RocketPage from "@/pages/RocketPage";
import "./home-shapes.css";

/** Jeu Rocket du thème Bulles : plein écran, sans barre de menu. */
export default function RocketShapes() {
  useEffect(() => {
    document.body.classList.add("theme-bubbles");
    return () => document.body.classList.remove("theme-bubbles");
  }, []);
  return (
    <div className="hs-root hs-cart hs-rocket bg-background min-h-screen">
      <div className="hs-cart-inner">
        <RocketPage />
      </div>
    </div>
  );
}
