/**
 * Sous-domaines du site : résolution publique (quel contenu servir pour
 * `vip.pmv2.fr` ?) et administration (CRUD + état du relais Cloudflare).
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdmin } from "@/lib/server/session.server";
import { cached, invalidateCache } from "@/lib/server-cache.server";
import { siteBaseUrlOrNull } from "@/lib/server/site-origin.server";
import {
  cloudflareConfigured,
  ensureWildcardRecord,
  findZone,
  getWildcardRecord,
  rootDomain,
} from "./cloudflare.server";
import { isSiteRoute } from "./site-routes";


const db = () => supabaseAdmin as any;

export type SubdomainConfig = {
  slug: string;
  label: string;
  mode: "home" | "page" | "route" | "menu" | "redirect";
  target_page_slug: string | null;
  target_menu_id: string | null;
  theme_key: string | null;
  nav_menu_id: string | null;
  redirect_url: string | null;
};

const MODES = ["home", "page", "route", "menu", "redirect"];

const THEMES = ["neon", "minimal"];

function fail(message: string) {
  return { success: false as const, error: message };
}

export function normalizeSubdomainSlug(raw: unknown): string {
  return String(raw ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

function uuidOrNull(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s : null;
}

function safeRedirect(raw: unknown): string | null {
  const s = String(raw ?? "").trim().slice(0, 500);
  if (!s) return null;
  return /^https:\/\/[a-z0-9.-]+/i.test(s) || /^\/(?!\/)/.test(s) ? s : null;
}

/** Étiquette de sous-domaine portée par l'hôte courant (ou null). */
export function subdomainLabelFromHost(host: string | null | undefined): string | null {
  const clean = String(host ?? "").replace(/^https?:\/\//i, "").split("/")[0]!.split(":")[0]!.toLowerCase();
  if (!clean || !clean.includes(".")) return null;
  const parts = clean.split(".").filter(Boolean);
  if (parts.length < 3) return null;
  const label = parts[0]!;
  if (label === "www") return null;
  return /^[a-z0-9-]{1,63}$/.test(label) ? label : null;
}

/** Configuration publique du sous-domaine courant (mise en cache 60 s). */
export async function resolveSubdomain(host: string | null | undefined): Promise<SubdomainConfig | null> {
  const label = subdomainLabelFromHost(host);
  if (!label) return null;
  return cached(`subdomain:${label}`, 60_000, async () => {
    const { data } = await db()
      .from("site_subdomains")
      .select("slug, label, mode, target_page_slug, target_menu_id, theme_key, nav_menu_id, redirect_url")
      .eq("slug", label)
      .eq("is_active", true)
      .maybeSingle();
    return (data as SubdomainConfig | null) ?? null;
  });
}

/** Compteur de visites, best-effort (jamais bloquant pour le rendu). */
export async function bumpSubdomainVisit(slug: string) {
  try {
    const { data } = await db().from("site_subdomains").select("visits").eq("slug", slug).maybeSingle();
    await db()
      .from("site_subdomains")
      .update({ visits: ((data?.visits as number) ?? 0) + 1, last_seen_at: new Date().toISOString() })
      .eq("slug", slug);
  } catch { /* silencieux */ }
}

async function cloudflareStatus() {
  const base = siteBaseUrlOrNull();
  const host = base ? base.replace(/^https?:\/\//, "") : "";
  const domain = host ? rootDomain(host) : "";
  if (!cloudflareConfigured()) {
    return { success: true as const, configured: false, domain, zone: null, wildcard: null, error: "Connexion Cloudflare non rattachée au projet" };
  }
  if (!domain) return { success: true as const, configured: true, domain: "", zone: null, wildcard: null, error: "Domaine du site inconnu" };
  try {
    const zone = await findZone(domain);
    if (!zone) return { success: true as const, configured: true, domain, zone: null, wildcard: null, error: `Zone ${domain} introuvable dans ce compte Cloudflare` };
    const wildcard = await getWildcardRecord(zone.id, domain);
    return {
      success: true as const,
      configured: true,
      domain,
      zone: { id: zone.id, name: zone.name },
      wildcard: wildcard ? { type: wildcard.type, content: wildcard.content, proxied: wildcard.proxied } : null,
      error: null as string | null,
    };
  } catch (e: any) {
    return { success: true as const, configured: true, domain, zone: null, wildcard: null, error: e?.message || "Erreur Cloudflare" };
  }
}

async function cloudflareRepair(originHost: string) {
  const base = siteBaseUrlOrNull();
  const host = base ? base.replace(/^https?:\/\//, "") : "";
  const domain = host ? rootDomain(host) : "";
  if (!cloudflareConfigured()) return fail("Connexion Cloudflare non rattachée au projet");
  if (!domain) return fail("Domaine du site inconnu");
  const target = String(originHost || "").replace(/^https?:\/\//, "").replace(/\/+$/, "") || host;
  const zone = await findZone(domain);
  if (!zone) return fail(`Zone ${domain} introuvable dans ce compte Cloudflare`);
  const res = await ensureWildcardRecord(zone.id, domain, target);
  return { success: true as const, domain, created: res.created, updated: res.updated, record: res.record };
}

export async function handleAdminSubdomains(body: Record<string, any>) {
  const action = String(body?.action ?? "");
  await requireAdmin(body?.session_token ?? null);

  switch (action) {
    case "list": {
      const { data, error } = await db()
        .from("site_subdomains").select("*").order("created_at", { ascending: false });
      if (error) return fail(error.message);
      const base = siteBaseUrlOrNull() || "";
      const domain = base ? rootDomain(base.replace(/^https?:\/\//, "")) : "";
      return { success: true as const, subdomains: data ?? [], domain };
    }

    case "create":
    case "update": {
      const slug = normalizeSubdomainSlug(body.slug);
      if (!slug) return fail("Nom de sous-domaine invalide");
      if (slug === "www") return fail("« www » est réservé");
      const mode = MODES.includes(String(body.mode)) ? String(body.mode) : "home";
      const theme = THEMES.includes(String(body.theme_key)) ? String(body.theme_key) : null;
      const payload: Record<string, unknown> = {
        slug,
        label: String(body.label ?? "").trim().slice(0, 80),
        mode,
        target_page_slug:
          mode === "page"
            ? String(body.target_page_slug ?? "").trim().slice(0, 60) || null
            : mode === "route"
              ? (isSiteRoute(body.target_page_slug) ? String(body.target_page_slug) : null)
              : null,
        target_menu_id: mode === "menu" ? uuidOrNull(body.target_menu_id) : null,
        theme_key: theme,
        nav_menu_id: uuidOrNull(body.nav_menu_id),
        redirect_url: mode === "redirect" ? safeRedirect(body.redirect_url) : null,
        is_active: body.is_active !== false,
      };
      if (mode === "page" && !payload["target_page_slug"]) return fail("Choisissez la page à afficher");
      if (mode === "route" && !payload["target_page_slug"]) return fail("Choisissez la page du site à afficher");
      if (mode === "menu" && !payload["target_menu_id"]) return fail("Choisissez le menu à afficher");
      if (mode === "redirect" && !payload["redirect_url"]) return fail("Adresse de redirection invalide");


      if (action === "create") {
        const { data, error } = await db().from("site_subdomains").insert(payload).select().single();
        if (error) return fail(error.message.includes("duplicate") ? "Ce sous-domaine existe déjà" : error.message);
        invalidateCache("subdomain");
        return { success: true as const, subdomain: data };
      }
      const id = uuidOrNull(body.id);
      if (!id) return fail("Sous-domaine introuvable");
      const { data, error } = await db().from("site_subdomains").update(payload).eq("id", id).select().single();
      if (error) return fail(error.message);
      invalidateCache("subdomain");
      return { success: true as const, subdomain: data };
    }

    case "toggle": {
      const id = uuidOrNull(body.id);
      if (!id) return fail("Sous-domaine introuvable");
      const { data, error } = await db()
        .from("site_subdomains").update({ is_active: body.is_active !== false }).eq("id", id).select().single();
      if (error) return fail(error.message);
      invalidateCache("subdomain");
      return { success: true as const, subdomain: data };
    }

    case "delete": {
      const id = uuidOrNull(body.id);
      if (!id) return fail("Sous-domaine introuvable");
      const { error } = await db().from("site_subdomains").delete().eq("id", id);
      if (error) return fail(error.message);
      invalidateCache("subdomain");
      return { success: true as const };
    }

    case "dns_status":
      return cloudflareStatus();

    case "dns_repair":
      return cloudflareRepair(String(body.origin_host ?? ""));

    default:
      return fail(`Action inconnue: ${action}`);
  }
}
