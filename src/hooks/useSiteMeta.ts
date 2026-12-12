import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { siteSettingsQuery } from "@/lib/publicQueries";

const CACHE_KEY = "site_settings_cache";

interface PwaSettings {
  site_title?: string;
  site_slogan?: string;
  banner_url?: string | null;
  pwa_icon_url?: string | null;
  pwa_name?: string | null;
  pwa_short_name?: string | null;
  pwa_description?: string | null;
  pwa_theme_color?: string | null;
  pwa_background_color?: string | null;
  pwa_display?: string | null;
  pwa_orientation?: string | null;
  pwa_categories?: string[] | null;
  pwa_icon_maskable?: boolean | null;
  pwa_install_prompt_enabled?: boolean | null;
}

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

const ensureLink = (rel: string, attrs: Record<string, string> = {}) => {
  // Identifier link by rel + sizes (if present) to avoid duplicates
  const sizes = attrs.sizes ? `[sizes="${attrs.sizes}"]` : ":not([sizes])";
  let el = document.querySelector(`link[rel="${rel}"]${sizes}`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement("link");
    el.rel = rel;
    document.head.appendChild(el);
  }
  Object.entries(attrs).forEach(([k, v]) => el!.setAttribute(k, v));
  return el;
};

const applyManifest = (s: PwaSettings) => {
  const name = s.pwa_name || s.site_title || "App";
  const shortName = (s.pwa_short_name || name).substring(0, 12);
  const description = s.pwa_description || s.site_slogan || name;
  const themeColor = s.pwa_theme_color || "#09090b";
  const bgColor = s.pwa_background_color || "#09090b";
  const display = s.pwa_display || "standalone";
  const orientation = s.pwa_orientation || "portrait";
  const categories = s.pwa_categories && s.pwa_categories.length > 0 ? s.pwa_categories : undefined;
  const iconUrl = s.pwa_icon_url || undefined;
  const maskable = s.pwa_icon_maskable !== false;
  // Manifeste en blob: : les adresses relatives n'y sont pas résolues, tout est donc absolu.
  const root = new URL("/", window.location.origin).href;

  const manifest: Record<string, unknown> = {
    name,
    short_name: shortName,
    description,
    start_url: root,
    scope: root,
    id: root,
    display,
    orientation,
    background_color: bgColor,
    theme_color: themeColor,
    lang: "fr",
    dir: "ltr",
  };
  if (categories) manifest.categories = categories;

  if (iconUrl) {
    const purposes = maskable ? "any maskable" : "any";
    manifest.icons = [
      { src: iconUrl, sizes: "192x192", type: "image/png", purpose: purposes },
      { src: iconUrl, sizes: "256x256", type: "image/png", purpose: purposes },
      { src: iconUrl, sizes: "384x384", type: "image/png", purpose: purposes },
      { src: iconUrl, sizes: "512x512", type: "image/png", purpose: purposes },
    ];
  }

  const blob = new Blob([JSON.stringify(manifest)], { type: "application/manifest+json" });
  const url = URL.createObjectURL(blob);

  let link = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.rel = "manifest";
    document.head.appendChild(link);
  }
  if (link.href.startsWith("blob:")) URL.revokeObjectURL(link.href);
  link.href = url;
};

const applyMeta = (s: PwaSettings) => {
    const title = s.site_title || "App";
    const pwaName = s.pwa_name || title;
    // Nom sous l'icône iOS = nom court du panel (comme short_name du manifeste).
    const shortName = (s.pwa_short_name || pwaName).substring(0, 12);
    const themeColor = s.pwa_theme_color || "#09090b";
    const bgColor = s.pwa_background_color || "#09090b";
    const iconUrl = s.pwa_icon_url || undefined;
    const bannerUrl = s.banner_url || undefined;

    // Le titre et la description SEO sont gérés par le rendu SSR (head() de la
    // route + pageMeta) afin de préserver les titres spécifiques à chaque page.
    // Ici on n'injecte que l'image de partage (bannière) et les balises PWA.
    if (bannerUrl) {
      setMeta("property", "og:image", bannerUrl);
      setMeta("name", "twitter:image", bannerUrl);
    }

  // Theme color (Chrome Android, Edge, Safari iOS 15+)
  ensureMeta("name", "theme-color", themeColor);

  // iOS (Safari) — Add to Home Screen
  ensureMeta("name", "apple-mobile-web-app-capable", "yes");
  ensureMeta("name", "mobile-web-app-capable", "yes");
  ensureMeta("name", "apple-mobile-web-app-title", shortName);
  ensureMeta("name", "apple-mobile-web-app-status-bar-style", "black-translucent");
  ensureMeta("name", "format-detection", "telephone=no");

  // Windows / Edge (legacy) tiles
  ensureMeta("name", "application-name", pwaName);
  ensureMeta("name", "msapplication-TileColor", bgColor);
  if (iconUrl) ensureMeta("name", "msapplication-TileImage", iconUrl);

  // Icons — multiple sizes for cross-platform support
  if (iconUrl) {
    // Standard favicon (browser tabs, bookmarks)
    ensureLink("icon", { href: iconUrl, type: "image/png", sizes: "any" });
    // Apple touch icons (iOS home screen + Safari pinned)
    ensureLink("apple-touch-icon", { href: iconUrl, sizes: "180x180" });
    ensureLink("apple-touch-icon", { href: iconUrl, sizes: "152x152" });
    ensureLink("apple-touch-icon", { href: iconUrl, sizes: "120x120" });
    // Android Chrome
    ensureLink("icon", { href: iconUrl, type: "image/png", sizes: "192x192" });
    ensureLink("icon", { href: iconUrl, type: "image/png", sizes: "512x512" });
  }

  // Dynamic web app manifest
  applyManifest(s);
};

export const useSiteMeta = () => {
  // Partage la même requête TanStack que la bannière : une seule lecture serveur.
  const { data: settings } = useQuery(siteSettingsQuery());

  useEffect(() => {
    // Applique le cache local immédiatement pour éviter un FOUC.
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) applyMeta(JSON.parse(raw) as PwaSettings);
    } catch {
      void 0;
    }
  }, []);

  useEffect(() => {
    if (!settings) return;
    applyMeta(settings as PwaSettings);
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(settings));
    } catch {
      void 0;
    }
  }, [settings]);
};
