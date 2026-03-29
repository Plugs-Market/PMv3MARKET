import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

const setMeta = (attr: string, key: string, content: string) => {
  const el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (el) el.content = content;
};

export const useSiteMeta = () => {
  useEffect(() => {
    supabase.functions.invoke("admin-website", { body: { action: "get_settings" } }).then(({ data }) => {
      if (!data?.success || !data.settings) return;
      const t = data.settings.site_title || "PLUGS MARKET";
      const s = data.settings.site_slogan || "";
      const desc = s ? `${t} — ${s}` : t;

      document.title = t;
      setMeta("property", "og:title", t);
      setMeta("name", "twitter:title", t);
      setMeta("name", "description", desc);
      setMeta("property", "og:description", desc);
      setMeta("name", "twitter:description", desc);

      if (data.settings.banner_url) {
        setMeta("property", "og:image", data.settings.banner_url);
        setMeta("name", "twitter:image", data.settings.banner_url);
      }
    });
  }, []);
};
