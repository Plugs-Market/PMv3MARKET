import { useQuery } from "@tanstack/react-query";
import HeroBanner from "@/components/HeroBanner";
import AnnouncementMarquee from "@/components/AnnouncementMarquee";
import { normalizeHomeAnnouncements } from "@/components/homePageBlocks";
import { homeSettingsQuery } from "@/lib/publicQueries";
import PageHomeSection, { type HomeSectionId } from "@/components/PageHomeSection";
import ShapesNav from "./ShapesNav";
import { useLocation } from "@/lib/router-compat";
import "./home-shapes.css";

const ORDER: HomeSectionId[] = ["categories", "best_sellers", "promos", "new_products", "reviews", "blog"];

/** Proposition d'accueil « formes CSS » — copie de l'accueil, sans le remplacer. */
export default function HomeShapes() {
  const preview = useLocation().pathname === "/accueil-v2";
  const settings = useQuery(homeSettingsQuery()).data as any;
  const announcements = normalizeHomeAnnouncements(settings?.home_announcements);
  return (
    <div className="hs-root bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />

      <div className="hs-hero-wrap">
        <HeroBanner />
      </div>
      {announcements.length > 0 && (
        <div className="hs-marquee">
          <AnnouncementMarquee
            items={announcements}
            bgColor={settings?.announcement_bg_color ?? null}
            textColor={settings?.announcement_text_color ?? null}
          />
        </div>
      )}

      {ORDER.map((id, i) => (
        <div key={id} data-id={id} className={`hs-section${i % 2 === 1 ? " hs-section--alt" : ""}`}>
          <PageHomeSection sectionId={id} categoryBase={preview ? "/boutique-v2" : "/"} allHref={preview ? "/boutique-v2?category=__all__" : "/?category=__all__"} />
        </div>
      ))}
      <ShapesNav />
    </div>
  );
}
