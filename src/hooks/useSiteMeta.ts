import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

const CACHE_KEY = "site_settings_cache";

const setMeta = (attr: string, key: string, content: string) => {
  const el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (el) el.content = content;
};

const applyMeta = (title: string, slogan: string, bannerUrl?: string | null) => {
  const desc = slogan ? `${title} — ${slogan}` : title;
  document.title = title;
  setMeta("property", "og:title", title);
  setMeta("name", "twitter:title", title);
  setMeta("name", "description", desc);
  setMeta("property", "og:description", desc);
  setMeta("name", "twitter:description", desc);
  if (bannerUrl) {
    setMeta("property", "og:image", bannerUrl);
    setMeta("name", "twitter:image", bannerUrl);
  }
};

export const useSiteMeta = () => {
  useEffect(() => {
    // Apply cached values immediately
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const c = JSON.parse(raw);
        applyMeta(c.site_title, c.site_slogan, c.banner_url);
      }
    } catch {}

    // Then fetch fresh
    supabase.functions.invoke("admin-website", { body: { action: "get_settings" } }).then(({ data }) => {
      if (data?.success && data.settings) {
        const t = data.settings.site_title || "PLUGS MARKET v2";
        const s = data.settings.site_slogan || "";
        applyMeta(t, s, data.settings.banner_url);
      }
    });
  }, []);
};
