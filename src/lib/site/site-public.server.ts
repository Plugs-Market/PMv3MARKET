import { publicReadClient as supabaseAdmin } from "@/lib/server/admin-client.server";
import { cached, invalidateCache } from "@/lib/server-cache.server";
import { isForeignSiteMedia, filterOwnMedia } from "@/lib/site/foreign-media";

/** Durée de vie courte : la bannière doit se propager vite après un enregistrement admin. */
const SETTINGS_TTL = 60_000;

let purgeAttempted = false;

/**
 * Suppression forcée d'une bannière héritée d'un autre projet (remix synchronisé).
 * La ligne est nettoyée en base pour que la boutique reparte de zéro et que
 * l'admin puisse téléverser la sienne.
 */
async function purgeForeignBanner(settings: any): Promise<any> {
  const foreignImage = isForeignSiteMedia(settings["banner_url"] as string | null);
  const videos = Array.isArray(settings["banner_videos"]) ? (settings["banner_videos"] as string[]) : [];
  const ownVideos = filterOwnMedia(videos);
  const foreignVideos = ownVideos.length !== videos.length;
  if (!foreignImage && !foreignVideos) return settings;

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (foreignImage) updates["banner_url"] = null;
  if (foreignVideos) updates["banner_videos"] = ownVideos;

  if (!purgeAttempted) {
    purgeAttempted = true;
    try {
      await supabaseAdmin.from("site_settings").update(updates as any).eq("id", 1);
    } catch {
      /* purge best-effort : l'assainissement ci-dessous protège l'affichage */
    }
  }
  return { ...settings, ...updates };
}

async function loadSiteSettings() {
  return cached("site:settings", SETTINGS_TTL, async () => {
    const { data, error } = await supabaseAdmin.from("site_settings").select("*").eq("id", 1).maybeSingle();
    if (error) return { success: false as const, error: error.message, settings: null };
    const settings = data ? await purgeForeignBanner(data) : data;
    return { success: true as const, settings };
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

/** Thème choisi par l'admin (lu côté serveur pour rendre directement le bon thème). */
export async function getDefaultThemeSlug(): Promise<string | null> {
  return cached("site:theme-slug", 60_000, async () => {
    const { data } = await supabaseAdmin.from("site_settings").select("default_theme_slug").limit(1).maybeSingle();
    return ((data as any)?.default_theme_slug as string | null) ?? null;
  });
}

export async function getPublicFaq() {
  return cached("site:faq", 60_000, async () => {
    const { data, error } = await supabaseAdmin
      .from("faq_items")
      .select("id, question, answer, sort_order")
      .order("sort_order");
    if (error) return { success: false as const, items: [] as { id: string; question: string; answer: string }[] };
    return { success: true as const, items: (data ?? []).map((r: any) => ({ id: r.id, question: r.question, answer: r.answer })) };
  });
}
