/**
 * Mode de cache réellement disponible sur cet appareil (mini-apps Telegram incluses).
 * - "sw"        : service worker actif → cache appareil complet (Android, Web, PWA).
 * - "http-only" : pas de service worker (Telegram iPhone) → cache navigateur seul,
 *                 efficace grâce aux adresses fixes et au cache d'un an.
 */
export type CacheMode = "sw" | "http-only";

export function isTelegramMiniApp(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { Telegram?: { WebApp?: { initData?: string } } };
  if (w.Telegram?.WebApp?.initData) return true;
  try {
    return /(^|\.)telegram\.org$/.test(new URL(document.referrer).hostname);
  } catch {
    return false;
  }
}

export async function getCacheMode(timeoutMs = 3000): Promise<CacheMode> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return "http-only";
  if (navigator.serviceWorker.controller) return "sw";
  const ready = navigator.serviceWorker.ready.then(() => "sw" as const).catch(() => "http-only" as const);
  const timer = new Promise<CacheMode>((r) => setTimeout(() => r("http-only"), timeoutMs));
  return Promise.race([ready, timer]);
}

let persistAsked = false;
/** Demande au téléphone de ne pas effacer le cache de l'app (si supporté). */
export function requestPersistentStorage(): void {
  if (persistAsked || typeof navigator === "undefined") return;
  persistAsked = true;
  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    /* ignore */
  }
}

/** Préchargement dans le cache navigateur (utile sans service worker). */
export function preloadIntoHttpCache(urls: Array<string | null | undefined>): void {
  if (typeof document === "undefined") return;
  for (const u of urls) {
    if (!u || u.startsWith("blob:") || u.startsWith("data:")) continue;
    if (document.head.querySelector(`link[rel="preload"][href="${CSS.escape(u)}"]`)) continue;
    const l = document.createElement("link");
    l.rel = "preload";
    l.as = "image";
    l.href = u;
    l.crossOrigin = "anonymous";
    document.head.appendChild(l);
  }
}
