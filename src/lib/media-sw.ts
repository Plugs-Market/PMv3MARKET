import { isTelegramMiniApp } from "./telegramCacheMode";
/**
 * Enregistrement du Service Worker médias.
 *
 * Il n'est activé que sur le site publié (jamais en développement ni dans la
 * prévisualisation Lovable) et peut être désactivé à tout moment avec `?sw=off`.
 */

const SW_PATH = "/sw.js";

function isBlockedContext(): boolean {
  if (typeof window === "undefined") return true;
  if (!import.meta.env.PROD) return true;
  let framed = false;
  try {
    framed = window.self !== window.top;
  } catch {
    framed = true;
  }
  // Mini-app Telegram Web / ordinateur : affichée dans un cadre, mais le cache doit fonctionner.
  if (framed && !isTelegramMiniApp()) return true;
  const host = window.location.hostname;
  if (host.startsWith("id-preview--") || host.startsWith("preview--")) return true;
  if (host === "lovableproject.com" || host.endsWith(".lovableproject.com")) return true;
  if (host === "lovableproject-dev.com" || host.endsWith(".lovableproject-dev.com")) return true;
  if (host === "beta.lovable.dev" || host.endsWith(".beta.lovable.dev")) return true;
  if (new URLSearchParams(window.location.search).get("sw") === "off") return true;
  return false;
}

async function unregisterMediaWorker(): Promise<void> {
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.allSettled(
      regs
        .filter((r) => (r.active?.scriptURL || r.installing?.scriptURL || "").endsWith(SW_PATH))
        .map((r) => r.unregister()),
    );
  } catch {
    /* ignore */
  }
}

export function registerMediaServiceWorker(): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  if (isBlockedContext()) {
    void unregisterMediaWorker();
    return;
  }
  navigator.serviceWorker.register(SW_PATH, { scope: "/" }).catch(() => {
    /* ignore */
  });
}

/** Vide les caches médias du Service Worker (utilisé par l'écran Stockage). */
export async function purgeServiceWorkerMedia(): Promise<void> {
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    reg?.active?.postMessage({ type: "PM_PURGE_MEDIA" });
  } catch {
    /* ignore */
  }
}
