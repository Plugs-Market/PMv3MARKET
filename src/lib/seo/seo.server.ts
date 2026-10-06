/**
 * Configuration SEO / ANTI-SEO du site (table `seo_settings`, ligne unique).
 *
 * Lecture serveur uniquement : la table est verrouillée (deny all) et n'est
 * jamais exposée au navigateur. Le rendu SSR consomme ces réglages via
 * `src/lib/seo/seo.functions.ts`.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { cached, invalidateCache } from "@/lib/server-cache.server";
import { SITE_SEO } from "@/config/site-seo";

const db = () => supabaseAdmin as any;

export interface SeoSettings {
  site_title: string;
  title_template: string;
  description: string;
  author: string;
  og_image: string;
  og_type: string;
  twitter_site: string;
  canonical_base: string;
  index_enabled: boolean;
  follow_enabled: boolean;
  noarchive: boolean;
  noimageindex: boolean;
  max_image_preview: string;
  max_snippet: number;
  verif_google: string;
  verif_bing: string;
  verif_yandex: string;
  verif_pinterest: string;
  jsonld_enabled: boolean;
  organization_name: string;
  organization_logo: string;
  sitemap_enabled: boolean;
  sitemap_include_blog: boolean;
  sitemap_include_pages: boolean;
  sitemap_include_products: boolean;
  robots_extra: string;
  stealth_mode: boolean;
  block_ai_bots: boolean;
  block_social_bots: boolean;
  stealth_exceptions: string[];
  updated_at?: string | null;
}

export const SEO_DEFAULTS: SeoSettings = {
  site_title: SITE_SEO.title,
  title_template: "%page% — %site%",
  description: SITE_SEO.description,
  author: SITE_SEO.author,
  og_image: SITE_SEO.image,
  og_type: "website",
  twitter_site: SITE_SEO.twitterSite,
  canonical_base: "",
  index_enabled: true,
  follow_enabled: true,
  noarchive: true,
  noimageindex: true,
  max_image_preview: "large",
  max_snippet: -1,
  verif_google: "",
  verif_bing: "",
  verif_yandex: "",
  verif_pinterest: "",
  jsonld_enabled: true,
  organization_name: "",
  organization_logo: "",
  sitemap_enabled: true,
  sitemap_include_blog: true,
  sitemap_include_pages: true,
  sitemap_include_products: false,
  robots_extra: "",
  stealth_mode: false,
  block_ai_bots: false,
  block_social_bots: false,
  stealth_exceptions: [],
  updated_at: null,
};

const CACHE_KEY = "seo:settings";
const TTL = 60_000;

export function invalidateSeoCache() {
  invalidateCache("seo");
}

export async function loadSeoSettings(): Promise<SeoSettings> {
  return cached(CACHE_KEY, TTL, async () => {
    try {
      // 4.115.0 — lit les réglages là où CETTE boutique les range (seo_settings
      // ou colonnes seo_* de site_settings), comme le fait le pont PMV2 KEY.
      const store = await import("./seo-store.server");
      const storage = await store.seoStore().catch(() => "seo_settings" as const);
      let row: Record<string, unknown> | null = null;
      if (storage === "seo_settings") {
        const { data } = await db().from("seo_settings").select("*").eq("id", 1).maybeSingle();
        row = data ?? null;
      } else {
        const { data } = await db().from("site_settings").select("*").order("id", { ascending: true }).limit(1).maybeSingle();
        if (data) {
          row = {};
          for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
            const col = store.CANONICAL_TO_COLUMN[k];
            if (col) row[col] = v;
          }
        }
      }
      if (!row) return SEO_DEFAULTS;
      const clean = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null && v !== undefined));
      return { ...SEO_DEFAULTS, ...clean } as SeoSettings;
    } catch {
      return SEO_DEFAULTS;
    }
  });
}

/* ------------------------------- Métadonnées ------------------------------- */

export interface SeoHead {
  title: string;
  /** Titre du site (pour %site%). */
  siteName: string;
  /** Gabarit des titres de pages (%page% / %site%). */
  titleTemplate: string;
  description: string;
  author: string;
  image: string;
  ogType: string;
  twitterSite: string;
  robots: string;
  canonicalBase: string;
  verifications: { name: string; content: string }[];
  jsonLd: string | null;
  stealth: boolean;
}

/* ------------------------------ Assainissement ----------------------------- */

/** URL http(s) uniquement : rejette javascript:, data:, vbscript: et malformé. */
export function sanitizeUrl(v: unknown, max = 1000): string {
  const raw = String(v ?? "").trim().slice(0, max);
  if (!raw) return "";
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    return u.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
}

/** Jeton de vérification moteur : charset strict. */
export function sanitizeToken(v: unknown, max = 200): string {
  return String(v ?? "").trim().replace(/[^A-Za-z0-9._-]/g, "").slice(0, max);
}

const ROBOTS_DIRECTIVES = /^(user-agent|allow|disallow|crawl-delay|sitemap|host|clean-param)\s*:/i;

/** robots_extra : uniquement des directives connues, 40 lignes max. */
export function sanitizeRobotsExtra(v: unknown): string {
  return String(v ?? "")
    .split(/\r?\n/)
    // eslint-disable-next-line no-control-regex
    .map((l) => l.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "").trim())
    .filter((l) => l.length > 0 && l.length <= 200 && (l.startsWith("#") || ROBOTS_DIRECTIVES.test(l)))
    .slice(0, 40)
    .join("\n");
}

/** Chemins toujours exemptés du mode discret (API machine, MCP, revendeurs). */
export const STEALTH_EXEMPT_PREFIXES = ["/api/", "/.well-known/", "/sw.js", "/manifest"];

export function buildRobotsDirective(s: SeoSettings): string {

  if (s.stealth_mode) {
    return "noindex, nofollow, noarchive, nosnippet, noimageindex, notranslate";
  }
  const parts: string[] = [];
  parts.push(s.index_enabled ? "index" : "noindex");
  parts.push(s.follow_enabled ? "follow" : "nofollow");
  if (s.noarchive) parts.push("noarchive");
  if (s.noimageindex) parts.push("noimageindex");
  if (s.max_image_preview) parts.push(`max-image-preview:${s.max_image_preview}`);
  if (typeof s.max_snippet === "number") parts.push(`max-snippet:${s.max_snippet}`);
  return parts.join(", ");
}

/** Neutralise tout contenu susceptible de casser une balise ou un script. */
function safeMeta(v: unknown, max = 500): string {
  return String(v ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, max);
}

export function buildSeoHead(s: SeoSettings): SeoHead {
  const stealth = s.stealth_mode === true;
  const verifications = stealth
    ? []
    : [
        { name: "google-site-verification", content: s.verif_google },
        { name: "msvalidate.01", content: s.verif_bing },
        { name: "yandex-verification", content: s.verif_yandex },
        { name: "p:domain_verify", content: s.verif_pinterest },
      ]
        .map((v) => ({ name: v.name, content: sanitizeToken(v.content) }))
        .filter((v) => v.content.length > 0);

  let jsonLd: string | null = null;
  if (!stealth && s.jsonld_enabled) {
    const base = sanitizeUrl(s.canonical_base);
    const logo = sanitizeUrl(s.organization_logo) || sanitizeUrl(s.og_image);
    jsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: safeMeta(s.organization_name || s.site_title || SITE_SEO.title, 200),
      ...(base ? { url: base } : {}),
      ...(logo ? { logo } : {}),
      ...(s.description ? { description: safeMeta(s.description) } : {}),
    })
      // Empêche toute sortie prématurée de la balise <script type="ld+json">
      .replace(/</g, "\\u003c")
      .replace(/>/g, "\\u003e")
      .replace(/&/g, "\\u0026");
  }

  return {
    title: safeMeta(s.site_title, 200) || SITE_SEO.title,
    siteName: safeMeta(s.site_title, 200) || SITE_SEO.title,
    titleTemplate: safeMeta(s.title_template, 200) || "%page% — %site%",
    description: safeMeta(s.description, 500) || SITE_SEO.description,
    author: safeMeta(s.author, 120) || SITE_SEO.author,
    image: stealth ? "" : sanitizeUrl(s.og_image),
    ogType: safeMeta(s.og_type, 40) || "website",
    twitterSite: safeMeta(s.twitter_site, 40),
    robots: buildRobotsDirective(s),
    canonicalBase: sanitizeUrl(s.canonical_base),
    verifications,
    jsonLd,
    stealth,
  };
}


/* -------------------------------- robots.txt ------------------------------- */

const SCRAPER_BOTS = [
  "HTTrack",
  "wget",
  "curl",
  "WebCopier",
  "SiteSucker",
  "WebReaper",
  "Teleport",
  "Offline Explorer",
];

const AI_BOTS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-Web",
  "anthropic-ai",
  "CCBot",
  "PerplexityBot",
  "Google-Extended",
  "Applebot-Extended",
  "Bytespider",
  "Amazonbot",
  "meta-externalagent",
  "Diffbot",
  "Omgilibot",
];

const SOCIAL_BOTS = [
  "Twitterbot",
  "facebookexternalhit",
  "Discordbot",
  "TelegramBot",
  "WhatsApp",
  "LinkedInBot",
  "Slackbot",
];

export function buildRobotsTxt(s: SeoSettings, origin: string): string {
  const lines: string[] = [];
  const block = (agents: string[], rule: string) => {
    for (const a of agents) {
      lines.push(`User-agent: ${a}`);
      lines.push(rule);
      lines.push("");
    }
  };

  if (s.block_ai_bots) block(AI_BOTS, "Disallow: /");
  if (s.block_social_bots) block(SOCIAL_BOTS, "Disallow: /");
  else if (!s.stealth_mode) block(["Twitterbot", "facebookexternalhit"], "Allow: /");

  block(SCRAPER_BOTS, "Disallow: /");

  lines.push("User-agent: *");
  if (s.stealth_mode) {
    // Les endpoints machine (API publique, MCP, revendeurs) restent toujours
    // accessibles : le mode discret ne concerne que l'indexation des pages.
    for (const p of STEALTH_EXEMPT_PREFIXES) lines.push(`Allow: ${p}`);
    for (const path of s.stealth_exceptions || []) {
      const clean = String(path || "").trim();
      if (/^\/[A-Za-z0-9._~\-/*$?=&%]{0,180}$/.test(clean)) lines.push(`Allow: ${clean}`);
    }
    lines.push("Disallow: /");
  } else {
    lines.push("Allow: /");
    lines.push("Disallow: /api/");
  }
  lines.push("");

  const extra = sanitizeRobotsExtra(s.robots_extra);
  if (extra) {
    lines.push(extra);
    lines.push("");
  }


  if (!s.stealth_mode && s.sitemap_enabled) {
    const base = (s.canonical_base || origin || "").replace(/\/$/, "");
    if (base) lines.push(`Sitemap: ${base}/sitemap.xml`);
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/* -------------------------------- sitemap.xml ------------------------------ */

const STATIC_PATHS = ["/", "/blog", "/infos", "/gifts", "/referrals", "/terms", "/privacy"];

export async function buildSitemapXml(s: SeoSettings, origin: string): Promise<string> {
  const base = (s.canonical_base || origin || "").replace(/\/$/, "");
  const entries: { loc: string; lastmod?: string; priority?: string }[] = [];

  if (!s.stealth_mode && s.sitemap_enabled) {
    for (const p of STATIC_PATHS) {
      entries.push({ loc: `${base}${p}`, priority: p === "/" ? "1.0" : "0.7" });
    }

    if (s.sitemap_include_blog) {
      try {
        const { data } = await db()
          .from("blog_posts")
          .select("slug, updated_at")
          .eq("is_published", true)
          .order("updated_at", { ascending: false })
          .limit(1000);
        for (const row of data || []) {
          if (row?.slug) entries.push({ loc: `${base}/blog/p/${row.slug}`, lastmod: row.updated_at, priority: "0.6" });
        }
      } catch {
        /* ignore */
      }
    }

    if (s.sitemap_include_pages) {
      try {
        const { data } = await db()
          .from("custom_pages")
          .select("slug, updated_at, is_published")
          .eq("is_published", true)
          .limit(500);
        for (const row of data || []) {
          if (row?.slug) entries.push({ loc: `${base}/p/${row.slug}`, lastmod: row.updated_at, priority: "0.6" });
        }
      } catch {
        /* ignore */
      }
    }

    if (s.sitemap_include_products) {
      try {
        const { data } = await db()
          .from("products")
          .select("id")
          .eq("is_active", true)
          .limit(1000);
        for (const row of data || []) {
          if (row?.id) entries.push({ loc: `${base}/product/${row.id}`, priority: "0.5" });
        }
      } catch {
        /* ignore */
      }
    }
  }

  const urls = entries
    .filter((e) => e.loc.startsWith("http"))
    .map((e) =>
      [
        "  <url>",
        `    <loc>${escapeXml(e.loc)}</loc>`,
        e.lastmod ? `    <lastmod>${new Date(e.lastmod).toISOString().slice(0, 10)}</lastmod>` : null,
        e.priority ? `    <priority>${e.priority}</priority>` : null,
        "  </url>",
      ]
        .filter(Boolean)
        .join("\n"),
    );

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
  ].join("\n");
}

function escapeXml(v: string) {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ------------------------------- Actions admin ----------------------------- */

const BOOL_FIELDS = [
  "index_enabled", "follow_enabled", "noarchive", "noimageindex", "jsonld_enabled",
  "sitemap_enabled", "sitemap_include_blog", "sitemap_include_pages", "sitemap_include_products",
  "stealth_mode", "block_ai_bots", "block_social_bots",
] as const;

/** Champs texte libres : longueur max + nettoyage des caractères de contrôle. */
const PLAIN_FIELDS: Record<string, number> = {
  site_title: 200,
  title_template: 120,
  description: 500,
  author: 120,
  organization_name: 200,
};

const URL_FIELDS = ["og_image", "canonical_base", "organization_logo"] as const;
const TOKEN_FIELDS = ["verif_google", "verif_bing", "verif_yandex", "verif_pinterest"] as const;
const OG_TYPES = ["website", "article", "product", "profile", "business.business"];
const IMAGE_PREVIEWS = ["none", "standard", "large"];

export async function getSeoSettingsAdmin() {
  const settings = await loadSeoSettings();
  return { success: true as const, settings };
}

export async function updateSeoSettings(body: Record<string, any>) {
  const patch: Record<string, any> = {};
  const input = body?.settings && typeof body.settings === "object" ? body.settings : body;
  if (!input || typeof input !== "object") throw new Error("Données invalides");

  for (const [f, max] of Object.entries(PLAIN_FIELDS)) {
    if (input[f] !== undefined) patch[f] = safeMeta(input[f], max);
  }

  for (const f of URL_FIELDS) {
    if (input[f] === undefined) continue;
    const raw = String(input[f] ?? "").trim();
    const clean = sanitizeUrl(raw);
    if (raw && !clean) throw new Error(`Adresse invalide pour « ${f} » : seules les URL http(s) sont acceptées.`);
    patch[f] = clean;
  }

  for (const f of TOKEN_FIELDS) {
    if (input[f] === undefined) continue;
    const raw = String(input[f] ?? "").trim();
    const clean = sanitizeToken(raw);
    if (raw && !clean) throw new Error(`Jeton de vérification invalide pour « ${f} ».`);
    patch[f] = clean;
  }

  if (input.og_type !== undefined) {
    const v = String(input.og_type || "website").trim();
    if (!OG_TYPES.includes(v)) throw new Error("Type de contenu (og:type) non autorisé.");
    patch["og_type"] = v;
  }

  if (input.max_image_preview !== undefined) {
    const v = String(input.max_image_preview || "large").trim();
    if (!IMAGE_PREVIEWS.includes(v)) throw new Error("Valeur d'aperçu d'image non autorisée.");
    patch["max_image_preview"] = v;
  }

  if (input.twitter_site !== undefined) {
    const raw = String(input.twitter_site ?? "").trim();
    const clean = raw ? `@${raw.replace(/^@/, "").replace(/[^A-Za-z0-9_]/g, "")}`.slice(0, 40) : "";
    if (raw && clean === "@") throw new Error("Compte Twitter/X invalide.");
    patch["twitter_site"] = clean;
  }

  if (input.robots_extra !== undefined) {
    patch["robots_extra"] = sanitizeRobotsExtra(input.robots_extra);
  }

  for (const f of BOOL_FIELDS) {
    if (input[f] !== undefined) patch[f] = input[f] === true || input[f] === "true";
  }

  if (input.max_snippet !== undefined) {
    const n = Number(input.max_snippet);
    patch["max_snippet"] = Number.isFinite(n) ? Math.max(-1, Math.min(320, Math.trunc(n))) : -1;
  }

  if (input.stealth_exceptions !== undefined) {
    const arr = Array.isArray(input.stealth_exceptions)
      ? input.stealth_exceptions
      : String(input.stealth_exceptions || "").split(/[\n,]/);
    patch["stealth_exceptions"] = arr
      .map((v: unknown) => String(v || "").trim())
      .filter((v: string) => /^\/[A-Za-z0-9._~\-/*$?=&%]{0,180}$/.test(v))
      .slice(0, 50);
  }

  patch["updated_at"] = new Date().toISOString();

  const { error } = await db()
    .from("seo_settings")
    .upsert({ id: 1, ...patch }, { onConflict: "id" });
  if (error) throw new Error(error.message);

  // Trace d'audit (auteur + champs modifiés) pour repérer toute modification non voulue.
  try {
    await db().from("mcp_audit_log").insert({
      actor_email: String(body?.admin_label || "admin"),
      action: "seo_settings_update",
      target: Object.keys(patch).join(","),
    });
  } catch {
    /* audit best-effort */
  }

  invalidateSeoCache();
  const settings = await loadSeoSettings();
  return { success: true as const, settings };
}


/** Aperçu exact du robots.txt et des balises servies. */
export async function previewSeoOutput(origin: string) {
  const settings = await loadSeoSettings();
  return {
    success: true as const,
    robots_txt: buildRobotsTxt(settings, origin),
    head: buildSeoHead(settings),
  };
}
