import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

const CACHE_KEY = "site_settings_cache";

interface SiteSettings {
  site_title: string;
  site_slogan: string;
  banner_url: string | null;
}

const getCached = (): SiteSettings => {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { site_title: "PLUGS MARKET v2", site_slogan: "DEMO TESTING APP", banner_url: null };
};

const HeroBanner = () => {
  const cached = getCached();
  const [title, setTitle] = useState(cached.site_title);
  const [slogan, setSlogan] = useState(cached.site_slogan);
  const [bannerUrl, setBannerUrl] = useState<string | null>(cached.banner_url);

  useEffect(() => {
    supabase.functions.invoke("admin-website", { body: { action: "get_settings" } }).then(({ data }) => {
      if (data?.success && data.settings) {
        const s: SiteSettings = {
          site_title: data.settings.site_title || "PLUGS MARKET v2",
          site_slogan: data.settings.site_slogan || "DEMO TESTING APP",
          banner_url: data.settings.banner_url || null,
        };
        setTitle(s.site_title);
        setSlogan(s.site_slogan);
        setBannerUrl(s.banner_url);
        localStorage.setItem(CACHE_KEY, JSON.stringify(s));
      }
    });
  }, []);

  return (
    <div
      className="w-full py-10 px-4 flex flex-col items-center justify-center gap-2 relative overflow-hidden"
      style={bannerUrl ? { backgroundImage: `url(${bannerUrl})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
    >
      {bannerUrl && <div className="absolute inset-0 bg-black/50" />}
      {!bannerUrl && <div className="absolute inset-0 bg-secondary" />}
      <h1 className="font-display text-3xl sm:text-4xl md:text-5xl font-black tracking-wider neon-text relative z-10">
        {title}
      </h1>
      <p className="text-muted-foreground text-xs sm:text-sm tracking-widest uppercase relative z-10">
        {slogan}
      </p>
    </div>
  );
};

export default HeroBanner;
