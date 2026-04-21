import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

const CACHE_KEY = "site_settings_cache";

const setMeta = (attr: string, key: string, content: string) => {
  const el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (el) el.content = content;
};

const ensureMeta = (attr: string, key: string, content: string) => {
  let el = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = content;
};

const applyManifest = (title: string, iconUrl?: string | null) => {
  const manifest: any = {
    name: title,
    short_name: title,
    start_url: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#09090b",
  };

  if (iconUrl) {
    manifest.icons = [
      { src: iconUrl, sizes: "192x192", type: "image/png" },
      { src: iconUrl, sizes: "512x512", type: "image/png" },
    ];
  }

  const blob = new Blob([JSON.stringify(manifest)], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  let link = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.rel = "manifest";
    document.head.appendChild(link);
  }
  // Revoke old blob URL if any
  if (link.href.startsWith("blob:")) URL.revokeObjectURL(link.href);
  link.href = url;
};

const applyMeta = (title: string, slogan: string, bannerUrl?: string | null, pwaIconUrl?: string | null) => {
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

  // Apple home screen
  ensureMeta("name", "apple-mobile-web-app-capable", "yes");
  ensureMeta("name", "apple-mobile-web-app-title", title);
  ensureMeta("name", "apple-mobile-web-app-status-bar-style", "black-translucent");
  ensureMeta("name", "theme-color", "#09090b");

  // Apple touch icon
  if (pwaIconUrl) {
    let appleIcon = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
    if (!appleIcon) {
      appleIcon = document.createElement("link");
      appleIcon.rel = "apple-touch-icon";
      document.head.appendChild(appleIcon);
    }
    appleIcon.href = pwaIconUrl;
  }

  // Dynamic manifest
  applyManifest(title, pwaIconUrl);
};

export const useSiteMeta = () => {
  useEffect(() => {
    // Apply cached values immediately
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const c = JSON.parse(raw);
        applyMeta(c.site_title, c.site_slogan, c.banner_url, c.pwa_icon_url);
      }
    } catch {}

    // Then fetch fresh
    supabase.functions.invoke("admin-website", { body: { action: "get_settings" } }).then(({ data }) => {
      if (data?.success && data.settings) {
        const t = data.settings.site_title || "PLUGS MARKET v2";
        const s = data.settings.site_slogan || "";
        applyMeta(t, s, data.settings.banner_url, data.settings.pwa_icon_url);
        // Update cache with all settings including default_view_mode
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(data.settings));
        } catch {}
      }
    });
  }, []);
};
