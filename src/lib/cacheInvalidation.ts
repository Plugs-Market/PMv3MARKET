/**
 * Invalidation automatique du cache local utilisateur.
 *
 * Compare la date du dernier changelog avec celle stockee en localStorage.
 * Si le cache local est anterieur a la derniere mise a jour publiee, on vide :
 *  - les caches localStorage connus (settings, vue produits, ordres widgets…)
 *  - le cache media IndexedDB (images / videos)
 *
 * Cela evite que des utilisateurs voient des assets casses (ex : video/photo
 * du header) apres un deploiement qui change la facon de servir le cache.
 */
import { changelogs } from "@/data/changelogs";
import { clearMediaCache } from "@/lib/mediaCache";

const STAMP_KEY = "app_cache_changelog_date";

/** Cles localStorage purgees lors d'une invalidation. Ajouter ici si besoin. */
const LOCAL_KEYS_TO_PURGE = [
  "site_settings_cache",
  "shop_data_cache",
  "shop_data_cache_v2",
  "product_view_mode",
  "admin_widget_order",
  "admin_widget_order_v2",
];

function latestChangelogDate(): string | null {
  for (const c of changelogs) {
    if (c?.date) return c.date;
  }
  return null;
}

export function runCacheInvalidationIfNeeded(): void {
  try {
    const latest = latestChangelogDate();
    if (!latest) return;

    const stored = localStorage.getItem(STAMP_KEY);

    // Premiere visite : on pose juste le tampon, pas de purge.
    if (!stored) {
      localStorage.setItem(STAMP_KEY, latest);
      return;
    }

    // Cache deja a jour : rien a faire.
    if (stored >= latest) return;

    // Cache obsolete -> purge localStorage cibles + cache media IndexedDB.
    for (const k of LOCAL_KEYS_TO_PURGE) {
      try { localStorage.removeItem(k); } catch { /* ignore */ }
    }
    // Best-effort : on ne bloque pas le boot sur le clear IndexedDB.
    void clearMediaCache().catch(() => {});

    localStorage.setItem(STAMP_KEY, latest);
  } catch {
    /* ignore */
  }
}
