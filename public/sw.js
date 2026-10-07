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
const ASSET_CACHE = "pm-assets-v2";
const ICON_CACHE = "pm-cat-icons-v1";
const KNOWN_CACHES = [MEDIA_CACHE, ASSET_CACHE, ICON_CACHE];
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

/* --- Cache réservé aux membres connectés --------------------------------- */
const FLAG_CACHE = "pm-flags";
const FLAG_URL = "/__pm_flag_cache_enabled";
let cacheEnabled = null; // null = inconnu, à relire depuis le cache de drapeaux

async function readCacheEnabled() {
  if (cacheEnabled !== null) return cacheEnabled;
  try {
    const cache = await caches.open(FLAG_CACHE);
    const hit = await cache.match(FLAG_URL);
    cacheEnabled = hit ? (await hit.text()) === "1" : false;
  } catch {
    cacheEnabled = false;
  }
  return cacheEnabled;
}

async function writeCacheEnabled(value) {
  cacheEnabled = !!value;
  try {
    const cache = await caches.open(FLAG_CACHE);
    await cache.put(FLAG_URL, new Response(value ? "1" : "0"));
  } catch {
    /* ignore */
  }
}

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  if (type === "PM_PURGE_MEDIA") {
    event.waitUntil(Promise.allSettled(KNOWN_CACHES.map((n) => caches.delete(n))));
  }
  if (type === "PM_SET_CACHE_ENABLED") {
    const value = !!(event.data && event.data.enabled);
    event.waitUntil(
      (async () => {
        await writeCacheEnabled(value);
        if (!value) await Promise.allSettled(KNOWN_CACHES.map((n) => caches.delete(n)));
      })(),
    );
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
  return /\/storage\/v1\/(object|render\/image)\/public\//.test(url.pathname);
}


/**
 * Uniquement les fichiers de build immuables (nom contenant une empreinte) et
 * les polices/images statiques. On ne met JAMAIS en cache un script sans
 * empreinte (`/sw.js`, scripts injectés par l'hôte Lovable, etc.) : ils
 * changent à chaque déploiement et une version périmée casse l'application
 * dans les webviews.
 */
function isBuiltAsset(url, sameOrigin) {
  if (!sameOrigin) return false;
  const path = url.pathname;
  if (path === "/sw.js") return false;
  if (/^\/(__lovable|_serverFn|api)\b/.test(path)) return false;
  if (path.startsWith("/__l5e/assets-v1/")) return true;
  if (/^\/(_build|assets)\//.test(path) && /[.-][a-zA-Z0-9_-]{8,}\.(?:js|css)$/.test(path)) return true;
  return /\.(?:woff2?|ttf|otf|png|jpe?g|webp|avif|gif|svg|ico)$/.test(path);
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

  const icon = media && url.searchParams.has("pmcat");
  const cacheName = icon ? ICON_CACHE : media ? MEDIA_CACHE : ASSET_CACHE;
  const max = icon ? 300 : media ? MEDIA_MAX_ENTRIES : ASSET_MAX_ENTRIES;

  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(req, { ignoreVary: true });
      if (hit) return hit;
      const allowed = await readCacheEnabled();
      try {
        const res = await fetch(req);
        if (allowed && res && (res.status === 200 || res.type === "opaque")) {
          cache.put(req, res.clone()).then(async () => {
            if (icon) {
              // Supprime les anciennes versions de la même icône (image changée par l'admin).
              const keys = await cache.keys();
              for (const k of keys) {
                try {
                  const ku = new URL(k.url);
                  if (ku.pathname === url.pathname && ku.searchParams.get("width") === url.searchParams.get("width") && ku.searchParams.get("pmcat") !== url.searchParams.get("pmcat")) await cache.delete(k);
                } catch { /* ignore */ }
              }
            }
            await trim(cacheName, max);
          }).catch(() => {});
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
