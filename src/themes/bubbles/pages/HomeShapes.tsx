import { useLayoutEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import HeroBanner from "@/components/HeroBanner";
import AnnouncementsCollapse from "./AnnouncementsCollapse";
import { DEFAULT_HOME_PAGE_BLOCKS, normalizeHomeAnnouncements, normalizeHomePageBlocks } from "@/components/homePageBlocks";
import { homeSettingsQuery } from "@/lib/publicQueries";
import PageHomeSection, { type HomeSectionId } from "@/components/PageHomeSection";
import ShapesNav from "./ShapesNav";

import "./home-shapes.css";

/** Accueil Bulles : sections dans l'ordre, la sélection et les limites du panel « Home Page ». */
export default function HomeShapes() {
  const settings = useQuery(homeSettingsQuery()).data as any;
  const announcements = normalizeHomeAnnouncements(settings?.home_announcements);
  const blocks = (settings?.home_page_blocks
    ? normalizeHomePageBlocks(settings.home_page_blocks)
    : DEFAULT_HOME_PAGE_BLOCKS
  ).filter((b) => b.enabled);

  // Fond alterné uniquement sur les sections réellement affichées.
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = listRef.current;
    if (!root) return;
    const apply = () => {
      let n = 0;
      root.querySelectorAll<HTMLElement>(":scope > .hs-section").forEach((el) => {
        const filled = !!el.querySelector(":scope > section");
        const alt = filled && n++ % 2 === 1;
        if (el.classList.contains("hs-section--alt") !== alt) el.classList.toggle("hs-section--alt", alt);
      });
    };
    apply();
    const mo = new MutationObserver(apply);
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);

  return (
    <div className="hs-root bg-background min-h-screen">
      <div className="hs-blob hs-blob--a" aria-hidden />
      <div className="hs-blob hs-blob--b" aria-hidden />

      <div className="hs-hero-wrap">
        <HeroBanner />
      </div>
      <AnnouncementsCollapse
        items={announcements}
        bgColor={settings?.announcement_bg_color ?? null}
        textColor={settings?.announcement_text_color ?? null}
      />

      <div ref={listRef}>
        {blocks.map((b) => (
          <div key={b.id} data-id={b.id} className="hs-section">
            <PageHomeSection
              sectionId={b.id as HomeSectionId}
              limit={b.limit}
              categoryIds={b.categoryIds}
              productIds={b.productIds}
              categoryBase="/"
              allHref="/?category=__all__"
            />
          </div>
        ))}
      </div>
      <ShapesNav />
    </div>
  );
}
