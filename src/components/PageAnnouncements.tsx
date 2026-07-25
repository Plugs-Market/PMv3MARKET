import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import AnnouncementMarquee from "@/components/AnnouncementMarquee";
import { normalizeHomeAnnouncements, type HomeAnnouncement } from "@/components/AdminHomePageConfig";

const readCache = (): any => {
  try {
    const raw = localStorage.getItem("site_settings_cache");
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return null;
};

/**
 * Bandeau d'annonces défilantes réutilisable (Page Builder).
 * Utilise la même source que la page d'accueil (site_settings).
 */
const PageAnnouncements = () => {
  const [items, setItems] = useState<HomeAnnouncement[]>(() => normalizeHomeAnnouncements(readCache()?.home_announcements));
  const [colors, setColors] = useState<{ bg: string | null; text: string | null }>(() => {
    const parsed = readCache();
    return { bg: parsed?.announcement_bg_color ?? null, text: parsed?.announcement_text_color ?? null };
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase
          .from("site_settings")
          .select("home_announcements, announcement_bg_color, announcement_text_color")
          .eq("id", 1)
          .maybeSingle();
        if (cancelled || !data) return;
        setItems(normalizeHomeAnnouncements((data as any).home_announcements));
        setColors({
          bg: (data as any).announcement_bg_color ?? null,
          text: (data as any).announcement_text_color ?? null,
        });
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, []);

  return <AnnouncementMarquee items={items} bgColor={colors.bg} textColor={colors.text} />;
};

export default PageAnnouncements;
