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
const BANNER_CACHE = "pm-banner-v2";
const PRODUCT_CACHE = "pm-products-v2";
const KNOWN_CACHES = [MEDIA_CACHE, ASSET_CACHE, ICON_CACHE, BANNER_CACHE, PRODUCT_CACHE];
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
    cachedVideos.clear(); videoBuffers.clear();
    event.waitUntil(Promise.allSettled(KNOWN_CACHES.map((n) => caches.delete(n))));
  }
  if (type === "PM_SET_CACHE_ENABLED") {
    const value = !!(event.data && event.data.enabled);
    event.waitUntil(
      (async () => {
        await writeCacheEnabled(value);
        if (!value) { cachedVideos.clear(); videoBuffers.clear(); }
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
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  const vParam = url.searchParams.has("pmban") ? "pmban" : url.searchParams.has("pmprod") ? "pmprod" : null;
  if (vParam) {
    const cacheName = vParam === "pmban" ? BANNER_CACHE : PRODUCT_CACHE;
    const max = vParam === "pmban" ? 20 : 500;
    if (isVideoRequest(req, url)) {
      // 4.116.1 : vidéo absente du cache → lecture native par le navigateur
      // (aucun relais de morceaux), enregistrement complet en arrière-plan.
      if (!cachedVideos.has(url.toString())) {
        event.waitUntil(saveVideo(url, cacheName, vParam, max));
        return;
      }
      event.respondWith(serveCachedVideo(req, url, cacheName));
      return;
    }
    event.respondWith(handleVersioned(req, url, cacheName, vParam, max));
    return;
  }
  // Lecture vidéo hors bannière : laisser le navigateur gérer les requêtes partielles.
  if (req.headers.has("range")) return;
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

/* --- Bannière d'accueil : image + vidéos, versionnées par fichier (pmban) --- */
async function purgeOtherVersions(cache, url, param) {
  const keys = await cache.keys();
  for (const k of keys) {
    try {
      const ku = new URL(k.url);
      if (ku.pathname === url.pathname && ku.searchParams.get("width") === url.searchParams.get("width") && ku.searchParams.get(param) !== url.searchParams.get(param)) await cache.delete(k);
    } catch { /* ignore */ }
  }
}

async function rangeFrom(res, rangeHeader) {
  const buf = await res.arrayBuffer();
  const size = buf.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(rangeHeader || "");
  let start = m && m[1] ? parseInt(m[1], 10) : 0;
  let end = m && m[2] ? parseInt(m[2], 10) : size - 1;
  if (m && !m[1] && m[2]) { start = Math.max(0, size - parseInt(m[2], 10)); end = size - 1; }
  if (start >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  end = Math.min(end, size - 1);
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": res.headers.get("content-type") || "application/octet-stream",
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
    },
  });
}

async function handleVersioned(req, url, cacheName, param, max) {
  const cache = await caches.open(cacheName);
  const key = url.toString();
  const range = req.headers.get("range");
  const hit = await cache.match(key, { ignoreVary: true });
  if (hit) return range ? rangeFrom(hit, range) : hit;
  const allowed = await readCacheEnabled();
  if (allowed) {
    // Enregistre le fichier complet une seule fois, en arrière-plan.
    fetch(key, { mode: "cors", credentials: "omit" })
      .then(async (full) => {
        if (full && full.status === 200) {
          await cache.put(key, full);
          await purgeOtherVersions(cache, url, param);
          await trim(cacheName, max);
        }
      })
      .catch(() => {});
  }
  return fetch(req);
}

/* --- 4.116.1 : vidéos versionnées servies depuis l'appareil ---------------- */
const cachedVideos = new Set();
const savingVideos = new Set();
const videoBuffers = new Map(); // LRU 2 entrées : url -> { buf, type }

function isVideoRequest(req, url) {
  return req.destination === "video" || req.headers.has("range") || /\.(mp4|webm|mov|m4v|ogv)$/i.test(url.pathname);
}

const videoIndexReady = (async () => {
  try {
    for (const name of [BANNER_CACHE, PRODUCT_CACHE]) {
      const cache = await caches.open(name);
      for (const k of await cache.keys()) {
        if (/\.(mp4|webm|mov|m4v|ogv)(\?|$)/i.test(k.url)) cachedVideos.add(k.url);
      }
    }
  } catch { /* ignore */ }
})();

async function saveVideo(url, cacheName, param, max) {
  await videoIndexReady;
  const key = url.toString();
  if (cachedVideos.has(key) || savingVideos.has(key)) return;
  if (!(await readCacheEnabled())) return;
  savingVideos.add(key);
  try {
    const full = await fetch(key, { mode: "cors", credentials: "omit" });
    if (full && full.status === 200) {
      const cache = await caches.open(cacheName);
      await cache.put(key, full);
      cachedVideos.add(key);
      await purgeOtherVersions(cache, url, param);
      await trim(cacheName, max);
    }
  } catch { /* ignore */ } finally {
    savingVideos.delete(key);
  }
}

async function serveCachedVideo(req, url, cacheName) {
  const key = url.toString();
  try {
    let entry = videoBuffers.get(key);
    if (!entry) {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(key, { ignoreVary: true });
      if (!hit) throw new Error("miss");
      entry = { buf: await hit.arrayBuffer(), type: hit.headers.get("content-type") || "video/mp4" };
      if (!entry.buf.byteLength) throw new Error("empty");
      videoBuffers.set(key, entry);
      while (videoBuffers.size > 2) videoBuffers.delete(videoBuffers.keys().next().value);
    }
    const size = entry.buf.byteLength;
    const range = req.headers.get("range");
    if (!range) {
      return new Response(entry.buf, { status: 200, headers: { "Content-Type": entry.type, "Content-Length": String(size), "Accept-Ranges": "bytes" } });
    }
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? parseInt(m[1], 10) : 0;
    let end = m && m[2] ? parseInt(m[2], 10) : size - 1;
    if (m && !m[1] && m[2]) { start = Math.max(0, size - parseInt(m[2], 10)); end = size - 1; }
    if (start >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    end = Math.min(end, size - 1);
    return new Response(entry.buf.slice(start, end + 1), {
      status: 206,
      headers: { "Content-Type": entry.type, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1), "Accept-Ranges": "bytes" },
    });
  } catch {
    // Copie abîmée : suppression puis repli réseau.
    cachedVideos.delete(key);
    videoBuffers.delete(key);
    try { (await caches.open(cacheName)).delete(key); } catch { /* ignore */ }
    return fetch(req);
  }
}
