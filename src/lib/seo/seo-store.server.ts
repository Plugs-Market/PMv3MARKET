/**
 * Kit 4.68.0 — Détection automatique du stockage des réglages SEO.
 *
 * Selon les remix, les réglages vivent soit dans une table dédiée
 * `seo_settings` (colonnes courtes), soit dans les colonnes `seo_*` de
 * `site_settings`. Le panel parle TOUJOURS en clés canoniques `seo_*` :
 * ce module traduit dans les deux sens et tolère les colonnes absentes.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type SeoStorage = "seo_settings" | "site_settings";

/** Clé canonique (`seo_*`) → colonne courte de la table dédiée. */
export const CANONICAL_TO_COLUMN: Record<string, string> = {
  seo_site_title: "site_title",
  seo_title_template: "title_template",
  seo_meta_description: "description",
  seo_author: "author",
  seo_canonical_url: "canonical_base",
  seo_og_image: "og_image",
  seo_og_type: "og_type",
  seo_twitter_handle: "twitter_site",
  seo_max_image_preview: "max_image_preview",
  seo_max_snippet: "max_snippet",
  seo_verification_google: "verif_google",
  seo_verification_bing: "verif_bing",
  seo_verification_yandex: "verif_yandex",
  seo_verification_pinterest: "verif_pinterest",
  seo_organization_name: "organization_name",
  seo_organization_logo: "organization_logo",
  seo_robots_extra: "robots_extra",
  seo_stealth_allowed_paths: "stealth_exceptions",
  seo_index: "index_enabled",
  seo_follow: "follow_enabled",
  seo_noarchive: "noarchive",
  seo_noimageindex: "noimageindex",
  seo_jsonld_enabled: "jsonld_enabled",
  seo_sitemap_enabled: "sitemap_enabled",
  seo_sitemap_include_blog: "sitemap_include_blog",
  seo_sitemap_include_pages: "sitemap_include_pages",
  seo_sitemap_include_products: "sitemap_include_products",
  seo_stealth_mode: "stealth_mode",
  seo_block_ai_bots: "block_ai_bots",
  seo_block_social_preview: "block_social_bots",
};

export const COLUMN_TO_CANONICAL: Record<string, string> = Object.fromEntries(
  Object.entries(CANONICAL_TO_COLUMN).map(([k, v]) => [v, k]),
);

const IGNORED_KEYS = new Set(["session_token", "action", "id", "created_at", "updated_at"]);

/** Traduit une clé quelconque (courte OU `seo_*`) vers la clé canonique. */
export function canonicalKey(key: string): string {
  if (CANONICAL_TO_COLUMN[key]) return key;
  return COLUMN_TO_CANONICAL[key] ?? key;
}

/** Traduit une clé quelconque vers la colonne réelle de la table visée. */
export function columnKey(key: string, storage: SeoStorage): string {
  if (storage === "seo_settings") return CANONICAL_TO_COLUMN[key] ?? key;
  // site_settings : les colonnes sont déjà nommées `seo_*`.
  return COLUMN_TO_CANONICAL[key] ? key : (CANONICAL_TO_COLUMN[key] ? key : key);
}

/** Ligne lue en base → objet en clés canoniques `seo_*`. */
export function toCanonical(row: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row ?? {})) {
    if (IGNORED_KEYS.has(k)) continue;
    out[canonicalKey(k)] = v;
  }
  return out;
}

/** Objet du panel (clés canoniques ou courtes) → colonnes de la table visée. */
export function toColumns(
  settings: Record<string, unknown>,
  storage: SeoStorage,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(settings ?? {})) {
    if (IGNORED_KEYS.has(k)) continue;
    const canonical = canonicalKey(k);
    if (storage === "seo_settings") {
      out[CANONICAL_TO_COLUMN[canonical] ?? canonical] = v;
    } else {
      out[canonical] = v;
    }
  }
  return out;
}

let cachedStore: { storage: SeoStorage; at: number } | null = null;
const STORE_TTL = 5 * 60 * 1000;

/**
 * Détecte la table réellement lisible : `seo_settings` puis `site_settings`.
 * Lève `unknown_resource:seo_settings` si aucune n'existe.
 */
export async function seoStore(): Promise<SeoStorage> {
  if (cachedStore && Date.now() - cachedStore.at < STORE_TTL) return cachedStore.storage;
  const db = supabaseAdmin as any;
  for (const table of ["seo_settings", "site_settings"] as SeoStorage[]) {
    try {
      const { error } = await db.from(table).select("*").limit(1);
      if (!error) {
        cachedStore = { storage: table, at: Date.now() };
        return table;
      }
    } catch {
      /* table absente : on tente la suivante */
    }
  }
  throw new Error("unknown_resource:seo_settings");
}

/** Nom de colonne signalé absent par PostgREST/Postgres, sinon `null`. */
export function missingColumnFromError(message: string): string | null {
  const m =
    /Could not find the '([^']+)' column/i.exec(message) ||
    /column "([^"]+)" of relation/i.exec(message) ||
    /column ([A-Za-z0-9_]+) does not exist/i.exec(message);
  return m?.[1] ?? null;
}

/**
 * Écrit en retirant, une par une, les colonnes que la base ne connaît pas
 * (12 tentatives max) au lieu d'échouer sur une seule colonne absente.
 */
export async function saveTolerant(
  storage: SeoStorage,
  values: Record<string, unknown>,
  writer?: (patch: Record<string, unknown>) => Promise<{ error: { message: string } | null }>,
): Promise<{ dropped: string[] }> {
  const db = supabaseAdmin as any;
  const write =
    writer ??
    (async (patch: Record<string, unknown>) => {
      if (storage === "seo_settings") {
        return await db.from("seo_settings").upsert({ id: 1, ...patch }, { onConflict: "id" });
      }
      const { data: existing } = await db
        .from("site_settings")
        .select("id")
        .order("id", { ascending: true })
        .limit(1)
        .maybeSingle();
      return existing
        ? await db.from("site_settings").update(patch).eq("id", existing.id)
        : await db.from("site_settings").insert(patch);
    });

  const patch = { ...values };
  const dropped: string[] = [];
  for (let attempt = 0; attempt < 12; attempt++) {
    const { error } = await write(patch);
    if (!error) return { dropped };
    const column = missingColumnFromError(error.message || "");
    if (!column || !(column in patch)) throw new Error(error.message);
    delete patch[column];
    dropped.push(column);
  }
  throw new Error("seo_save_failed");
}
