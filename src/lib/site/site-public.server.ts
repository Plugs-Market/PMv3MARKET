import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { cached, invalidateCache } from "@/lib/server-cache.server";

/** Durée de vie courte : la bannière doit se propager vite après un enregistrement admin. */
const SETTINGS_TTL = 60_000;

async function loadSiteSettings() {
  return cached("site:settings", SETTINGS_TTL, async () => {
    const { data, error } = await supabaseAdmin.from("site_settings").select("*").eq("id", 1).maybeSingle();
    if (error) return { success: false as const, error: error.message, settings: null };
    return { success: true as const, settings: data };
  });
}

/**
 * Réglages publics du site.
 *
 * `minUpdatedAt` = horodatage déjà connu du visiteur (lu en direct côté client).
 * Si l'instance serveur sert une version plus ancienne (cache mémoire d'un
 * autre worker que celui qui a traité l'enregistrement admin), on purge et on
 * relit la base : la nouvelle bannière apparaît immédiatement.
 */
export async function getSiteSettings(minUpdatedAt?: string | null) {
  let res = await loadSiteSettings();
  if (minUpdatedAt) {
    const current = (res?.settings as { updated_at?: string } | null)?.updated_at ?? "";
    if (!current || current < minUpdatedAt) {
      invalidateCache("site:settings");
      res = await loadSiteSettings();
    }
  }
  return res;
}

export async function getSocialLinks() {
  return cached("site:social", 5 * 60_000, async () => {
    const { data, error } = await supabaseAdmin
      .from("social_links")
      .select("*")
      .eq("is_active", true)
      .order("sort_order");
    if (error) return { success: false as const, error: error.message, links: [] };
    return { success: true as const, links: data ?? [] };
  });
}

export async function getPublicTheme() {
  return cached("site:theme", 60_000, async () => {
    const { data: def } = await supabaseAdmin
      .from("theme_palettes")
      .select("*")
      .eq("is_default", true)
      .maybeSingle();
    if (def) return { success: true as const, theme: def };
    const { data } = await supabaseAdmin.from("theme_settings").select("*").eq("id", 1).maybeSingle();
    return { success: true as const, theme: data };
  });
}
