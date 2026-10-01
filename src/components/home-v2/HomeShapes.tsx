import { ArrowRight } from "lucide-react";
import { Link } from "@/lib/router-compat";
import PageHomeSection, { type HomeSectionId } from "@/components/PageHomeSection";
import ShapesNav from "./ShapesNav";
import "./home-shapes.css";

const ORDER: HomeSectionId[] = ["categories", "best_sellers", "promos", "new_products", "reviews", "blog"];

/** Proposition d'accueil « formes CSS » — copie de l'accueil, sans le remplacer. */
export default function HomeShapes() {
  return (
    <div className="hs-root bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />

      <header className="hs-hero">
        <div className="hs-hero-shape" aria-hidden />
        <span className="hs-tag">Nouveau design</span>
        <h1 className="mt-3">PMv2 MARKET</h1>
        <p>
          Le catalogue, les promotions et les avis de la communauté, dans une interface taillée
          en formes nettes : hexagones, biseaux et vagues, sans artifice.
        </p>
        <Link to="/" className="hs-hero-cta">
          Voir la boutique <ArrowRight size={14} />
        </Link>
      </header>

      {ORDER.map((id, i) => (
        <div key={id} data-id={id} className={`hs-section${i % 2 === 1 ? " hs-section--alt" : ""}`}>
          <PageHomeSection sectionId={id} />
        </div>
      ))}
      <ShapesNav />
    </div>
  );
}
