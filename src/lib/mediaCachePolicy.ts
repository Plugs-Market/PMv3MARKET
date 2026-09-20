/**
 * Politique du cache média : l'enregistrement local des photos/vidéos est
 * RÉSERVÉ aux membres authentifiés. Les visiteurs non connectés ne stockent
 * rien (ni côté page, ni côté Service Worker).
 */

const STORAGE_KEY = "pm_media_cache_enabled";

let enabled = false;
let hydrated = false;

function hydrate(): void {
  if (hydrated) return;
  hydrated = true;
  try {
    enabled = localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    enabled = false;
  }
}

export function isMediaCacheEnabled(): boolean {
  if (typeof window === "undefined") return false;
  hydrate();
  return enabled;
}

function notifyServiceWorker(value: boolean): void {
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.ready
      .then((reg) => {
        reg.active?.postMessage({ type: "PM_SET_CACHE_ENABLED", enabled: value });
      })
      .catch(() => {});
  } catch {
    /* ignore */
  }
}

/** Active/désactive le cache média (appelé depuis l'authentification). */
export function setMediaCacheEnabled(value: boolean): void {
  if (typeof window === "undefined") return;
  hydrate();
  const changed = enabled !== value;
  enabled = value;
  try {
    if (value) localStorage.setItem(STORAGE_KEY, "1");
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  notifyServiceWorker(value);
  if (changed && !value) {
    // Déconnexion : on ne garde aucun média du membre précédent.
    void import("./mediaCache").then((m) => m.purgeAllMediaCaches()).catch(() => {});
  }
}
