import { requestPersistentStorage } from "./telegramCacheMode";
/**
 * Politique du cache média : le cache appartient à l'APPAREIL, pas au compte.
 * Il s'active dès qu'un membre s'est connecté au moins une fois sur cet
 * appareil, puis reste actif (les fichiers stockés sont les photos et vidéos
 * publiques de la boutique). Seul le bouton « Vider le cache média » purge.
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

/** Active le cache média sur cet appareil (appelé à la connexion). */
export function setMediaCacheEnabled(value: boolean): void {
  if (typeof window === "undefined") return;
  hydrate();
  enabled = value;
  try {
    if (value) localStorage.setItem(STORAGE_KEY, "1");
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  notifyServiceWorker(value);
  if (value) requestPersistentStorage();
  // Aucune purge automatique : le cache est lié à l'appareil, pas au compte.
}

