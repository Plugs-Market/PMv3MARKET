/* eslint-disable no-undef */
/**
 * Service Worker médias — PLUGS MARKET
 *
 * Objectif unique : ne jamais retélécharger deux fois la même image / vidéo /
 * police déjà vue par l'utilisateur. Il ne met JAMAIS en cache les pages HTML,
 * les appels API ou les données : aucun risque d'écran blanc ou de version
 * périmée de l'application.
 */

const MEDIA_CACHE = "pm-media-v1";
const ASSET_CACHE = "pm-assets-v1";
const KNOWN_CACHES = [MEDIA_CACHE, ASSET_CACHE];
const MEDIA_MAX_ENTRIES = 400;
const ASSET_MAX_ENTRIES = 200;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.allSettled(
        names
          .filter((n) => n.startsWith("pm-") && !KNOWN_CACHES.includes(n))
          .map((n) => caches.delete(n)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  if (type === "PM_PURGE_MEDIA") {
    event.waitUntil(Promise.allSettled(KNOWN_CACHES.map((n) => caches.delete(n))));
  }
});

/** Limite grossière du nombre d'entrées (FIFO) pour éviter une croissance infinie. */
async function trim(cacheName, max) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= max) return;
    const excess = keys.length - max;
    for (let i = 0; i < excess; i++) await cache.delete(keys[i]);
  } catch {
    /* ignore */
  }
}

function isStorageMedia(url) {
  return (
    /\/storage\/v1\/(object|render\/image)\/public\//.test(url.pathname) ||
    /\/storage\/v1\/object\/sign\//.test(url.pathname) === false && false
  );
}

function isBuiltAsset(url, sameOrigin) {
  if (!sameOrigin) return false;
  if (url.pathname.startsWith("/__l5e/assets-v1/")) return true;
  if (/^\/(_build|assets)\//.test(url.pathname)) return true;
  return /\.(?:js|css|woff2?|ttf|otf|png|jpe?g|webp|avif|gif|svg|ico)$/.test(url.pathname);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  // Lecture vidéo en streaming : laisser le navigateur gérer les requêtes partielles.
  if (req.headers.has("range")) return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost") return;

  const sameOrigin = url.origin === self.location.origin;
  const media = isStorageMedia(url);
  const asset = isBuiltAsset(url, sameOrigin);
  if (!media && !asset) return;

  const cacheName = media ? MEDIA_CACHE : ASSET_CACHE;
  const max = media ? MEDIA_MAX_ENTRIES : ASSET_MAX_ENTRIES;

  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(req, { ignoreVary: true });
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && (res.status === 200 || res.type === "opaque")) {
          cache.put(req, res.clone()).then(() => trim(cacheName, max)).catch(() => {});
        }
        return res;
      } catch (err) {
        const stale = await cache.match(req, { ignoreVary: true });
        if (stale) return stale;
        throw err;
      }
    })(),
  );
});
