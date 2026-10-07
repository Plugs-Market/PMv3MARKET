/**
 * IndexedDB-backed cache for remote images & videos.
 * - Stores Blobs keyed by URL
 * - LRU eviction with a soft quota (default 1 GB)
 * - Entries older than MAX_AGE_MS are considered stale and refetched
 * - Fully optional: any failure falls back transparently to the original URL
 */
import { isMediaCacheEnabled } from "./mediaCachePolicy";


const DB_NAME = "media-cache-v1";
const STORE = "blobs";
const META = "meta";
const MAX_BYTES = 1024 * 1024 * 1024; // repli quand l'appareil ne sait pas dire son espace
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/* --- Plafond dynamique basé sur l'espace réellement disponible ------------ */
const QUOTA_FLOOR = 256 * 1024 * 1024; // 256 Mo
const QUOTA_CEILING = 20 * 1024 * 1024 * 1024; // 20 Go
const QUOTA_SHARE = 0.7;
const QUOTA_TTL_MS = 5 * 60 * 1000;

let quotaCache: { value: number; at: number } | null = null;

/**
 * Plafond du cache média calculé à partir de l'espace accordé par l'appareil :
 * 70 % de l'espace libre, borné entre 256 Mo et 20 Go. Repli 1 Go si le
 * navigateur ne fournit pas l'information.
 */
export async function getMediaQuota(): Promise<number> {
  const now = Date.now();
  if (quotaCache && now - quotaCache.at < QUOTA_TTL_MS) return quotaCache.value;
  let value = MAX_BYTES;
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      const quota = e.quota || 0;
      const usage = e.usage || 0;
      const free = Math.max(0, quota - usage);
      if (quota > 0) {
        value = Math.min(QUOTA_CEILING, Math.max(QUOTA_FLOOR, Math.floor(free * QUOTA_SHARE)));
      }
    }
  } catch {
    value = MAX_BYTES;
  }
  quotaCache = { value, at: now };
  return value;
}


type Entry = {
  url: string;
  blob: Blob;
  size: number;
  createdAt: number;
  lastUsed: number;
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: "url" });
        s.createIndex("lastUsed", "lastUsed");
      }
      if (!db.objectStoreNames.contains(META)) {
        db.createObjectStore(META);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(db: IDBDatabase, mode: IDBTransactionMode) {
  return db.transaction([STORE, META], mode);
}

async function getEntry(url: string): Promise<Entry | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const r = tx(db, "readonly").objectStore(STORE).get(url);
    r.onsuccess = () => resolve(r.result as Entry | undefined);
    r.onerror = () => reject(r.error);
  });
}

async function putEntry(entry: Entry): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = tx(db, "readwrite");
    t.objectStore(STORE).put(entry);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

async function touch(url: string): Promise<void> {
  try {
    const db = await openDB();
    const t = tx(db, "readwrite");
    const store = t.objectStore(STORE);
    const r = store.get(url);
    r.onsuccess = () => {
      const e = r.result as Entry | undefined;
      if (e) {
        e.lastUsed = Date.now();
        store.put(e);
      }
    };
  } catch {
    /* ignore */
  }
}

async function totalSize(): Promise<number> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    let total = 0;
    const req = tx(db, "readonly").objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const cur = req.result;
      if (cur) {
        total += (cur.value as Entry).size || 0;
        cur.continue();
      } else resolve(total);
    };
    req.onerror = () => reject(req.error);
  });
}

async function evictIfNeeded(incoming: number): Promise<void> {
  try {
    let total = await totalSize();
    if (total + incoming <= MAX_BYTES) return;
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const t = tx(db, "readwrite");
      const idx = t.objectStore(STORE).index("lastUsed");
      const cur = idx.openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c) return resolve();
        const e = c.value as Entry;
        c.delete();
        total -= e.size || 0;
        if (total + incoming <= MAX_BYTES) return resolve();
        c.continue();
      };
      cur.onerror = () => reject(cur.error);
    });
  } catch {
    /* ignore */
  }
}

/**
 * Couche blob: DÉSACTIVÉE.
 *
 * Les médias sont désormais mis en cache par le Service Worker (`public/sw.js`)
 * et par le cache HTTP long durée des fichiers stockés. Servir des URLs `blob:`
 * aux <img>/<video> provoquait des images cassées quand une URL d'objet était
 * révoquée ou expirait entre deux sessions. On garde l'API (et les statistiques
 * de stockage) mais on renvoie toujours l'URL d'origine.
 */
const BLOB_LAYER_ENABLED = false;

const inflight = new Map<string, Promise<string>>();
const objectUrls = new Map<string, string>();
const warmInflight = new Set<string>();
const scheduledWarm = new Map<string, number>();

function makeObjectUrl(url: string, blob: Blob): string {
  const existing = objectUrls.get(url);
  if (existing) return existing;
  const obj = URL.createObjectURL(blob);
  objectUrls.set(url, obj);
  return obj;
}

/**
 * Synchronous lookup: returns a cached object URL only if we already have the blob
 * in memory or a previously created object URL exists. Never triggers a fetch.
 */
export function peekCachedUrl(url: string): string | undefined {
  if (!BLOB_LAYER_ENABLED) return undefined;
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return undefined;
  return objectUrls.get(url);
}

/**
 * Async lookup that ONLY hits IndexedDB (never the network). Returns a blob:
 * URL if the asset is already cached locally from a previous session, otherwise
 * undefined. Use this to hydrate media components on cold boots so repeat
 * visitors serve the file from disk instead of refetching.
 */
export async function getCachedUrlFromDisk(url: string): Promise<string | undefined> {
  if (!BLOB_LAYER_ENABLED) return undefined;
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return undefined;
  const inMem = objectUrls.get(url);
  if (inMem) return inMem;
  try {
    const entry = await getEntry(url);
    if (entry && Date.now() - entry.createdAt < MAX_AGE_MS) {
      void touch(url);
      return makeObjectUrl(url, entry.blob);
    }
  } catch { /* ignore */ }
  return undefined;
}

/** Drop a previously-created object URL (e.g. after a load error). */
export function discardCachedObjectUrl(url: string): void {
  const obj = objectUrls.get(url);
  if (obj) {
    try { URL.revokeObjectURL(obj); } catch { /* ignore */ }
    objectUrls.delete(url);
  }
}

/**
 * Supprime définitivement un média des caches locaux : entrée IndexedDB,
 * URL d'objet en mémoire ET entrées du Service Worker (`pm-media-*`), y compris
 * les variantes transformées/versionnées de la même URL de base.
 *
 * Utilisé quand l'admin remplace la bannière : l'ancien fichier ne doit plus
 * jamais être servi depuis le cache du visiteur.
 */
export async function removeCachedMedia(url: string): Promise<void> {
  if (!url) return;
  discardCachedObjectUrl(url);
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const t = tx(db, "readwrite");
      t.objectStore(STORE).delete(url);
      t.oncomplete = () => resolve();
      t.onerror = () => resolve();
    });
  } catch { /* ignore */ }

  try {
    if (typeof caches === "undefined") return;
    // On cible le nom de fichier : il est unique par upload et présent aussi
    // bien dans l'URL d'origine que dans l'URL transformée/versionnée.
    const fileName = url.split("?")[0].split("/").pop() || "";
    if (!fileName) return;
    const names = await caches.keys();
    for (const name of names) {
      if (!name.startsWith("pm-")) continue;
      const cache = await caches.open(name);
      const keys = await cache.keys();
      await Promise.all(
        keys.filter((r) => r.url.includes(fileName)).map((r) => cache.delete(r))
      );
    }
    cachedIndex.clear();
    missIndex.clear();
    indexHydrated = null;
  } catch { /* ignore */ }

}


/* ------------------------------------------------------------------------ *
 * Couche ACTIVE : Cache Storage (`pm-media-v1`).
 *
 * Même cache que celui utilisé par le Service Worker (`public/sw.js`), donc
 * aucune URL `blob:` n'est jamais servie à un <img>/<video> : les médias
 * gardent leur URL d'origine et sont resservis depuis le disque.
 * Fonctionne aussi quand le Service Worker est indisponible (aperçu, dev).
 * ------------------------------------------------------------------------ */

export const MEDIA_CACHE_NAME = "pm-media-v1";
const KNOWN_CACHE_PREFIX = "pm-";

function cacheStorageAvailable(): boolean {
  return typeof caches !== "undefined";
}

function isCacheableMediaUrl(url: string): boolean {
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return false;
  try {
    const u = new URL(url, typeof location !== "undefined" ? location.href : "https://localhost");
    if (u.protocol !== "https:" && u.hostname !== "localhost") return false;
    return true;
  } catch {
    return false;
  }
}

async function cacheStorageSize(cache: Cache): Promise<number> {
  let total = 0;
  const keys = await cache.keys();
  for (const req of keys) {
    const res = await cache.match(req, { ignoreVary: true });
    total += await responseSize(res);
  }
  return total;
}

async function responseSize(res: Response | undefined): Promise<number> {
  if (!res) return 0;
  const len = Number(res.headers.get("content-length") || 0);
  if (len > 0) return len;
  try {
    const blob = await res.clone().blob();
    return blob.size;
  } catch {
    return 0;
  }
}

/* --- Index mémoire des URLs déjà présentes dans le cache ------------------ */
const cachedIndex = new Set<string>();
const missIndex = new Set<string>();
let indexHydrated: Promise<void> | null = null;

function indexKey(url: string): string {
  try {
    return new URL(url, typeof location !== "undefined" ? location.href : "https://localhost").href;
  } catch {
    return url;
  }
}

/** Charge une seule fois la liste des URLs déjà en cache (évite les match répétés). */
async function hydrateIndex(): Promise<void> {
  if (indexHydrated) return indexHydrated;
  indexHydrated = (async () => {
    try {
      if (!cacheStorageAvailable()) return;
      const cache = await caches.open(MEDIA_CACHE_NAME);
      for (const req of await cache.keys()) cachedIndex.add(indexKey(req.url));
    } catch {
      /* ignore */
    }
  })();
  return indexHydrated;
}

/** Vrai si le fichier est déjà stocké sur l'appareil (aucun téléchargement requis). */
export async function isMediaCached(url: string): Promise<boolean> {
  if (!url || !cacheStorageAvailable() || !isCacheableMediaUrl(url)) return false;
  const key = indexKey(url);
  if (cachedIndex.has(key)) return true;
  if (missIndex.has(key)) return false;
  await hydrateIndex();
  if (cachedIndex.has(key)) return true;
  try {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const hit = await cache.match(url, { ignoreVary: true });
    if (hit) {
      cachedIndex.add(key);
      return true;
    }
  } catch {
    /* ignore */
  }
  missIndex.add(key);
  return false;
}

/** Éviction FIFO grossière quand le cache dépasse le plafond de l'appareil. */
async function trimMediaCache(cache: Cache): Promise<void> {
  try {
    const limit = await getMediaQuota();
    let total = await cacheStorageSize(cache);
    if (total <= limit) return;
    const keys = await cache.keys();
    for (const req of keys) {
      const res = await cache.match(req, { ignoreVary: true });
      const size = await responseSize(res);
      await cache.delete(req);
      cachedIndex.delete(indexKey(req.url));
      total -= size;
      if (total <= limit) return;
    }
  } catch {
    /* ignore */
  }
}

/**
 * Enregistre un média dans le cache local (photos, vidéos, autres fichiers).
 * Ne télécharge jamais un fichier déjà présent sur l'appareil.
 */
export async function warmCache(url: string): Promise<void> {
  if (!isMediaCacheEnabled()) return;
  if (!cacheStorageAvailable()) return;
  if (!isCacheableMediaUrl(url)) return;
  if (warmInflight.has(url)) return;
  const key = indexKey(url);
  if (cachedIndex.has(key)) return;
  warmInflight.add(url);
  try {
    if (await isMediaCached(url)) return;
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const res = await fetch(url, { mode: "cors", credentials: "omit", cache: "force-cache" });
    if (!res || !res.ok) return;
    await cache.put(url, res.clone());
    cachedIndex.add(key);
    missIndex.delete(key);
    void trimMediaCache(cache);
  } catch {
    /* ignore */
  } finally {
    warmInflight.delete(url);
  }
}


/** Met en cache une liste d'URLs en arrière-plan (galeries, listes produits). */
export function warmCacheMany(urls: Array<string | null | undefined>, delayMs = 1200): void {
  if (typeof window === "undefined") return;
  if (!isMediaCacheEnabled()) return;
  const unique = Array.from(new Set(urls.filter((u): u is string => !!u)));
  unique.forEach((u, i) => scheduleWarmCache(u, delayMs + i * 120));
}

/**
 * Warm important media immediately, but wait for the browser's own HTTP request
 * to populate cache first. This avoids double-downloading large hero videos on
 * the first visit while still making repeat visits resolve to blob: instantly.
 */
export function warmCacheAfterNativeLoad(url: string, delayMs = 350): void {
  if (!isMediaCacheEnabled()) return;
  if (!isCacheableMediaUrl(url)) return;
  if (warmInflight.has(url) || scheduledWarm.has(url)) return;
  const timer = window.setTimeout(() => {
    scheduledWarm.delete(url);
    void warmCache(url);
  }, delayMs);
  scheduledWarm.set(url, timer);
}

/**
 * Preload a hero video using the native media pipeline. This can stream/range
 * the file and is much safer than fetch()+blob for empty-cache first visits.
 */
export function preloadNativeMedia(url: string): void {
  // Chrome ignores `<link rel="preload" as="video">` and logs a warning.
  // The visible `<video preload="auto">` is the fastest reliable native path;
  // app-level cache warming starts after the first frame/data events.
  void url;
}

/**
 * Queue cache warming after the browser had a chance to load visible media.
 * On cold/private sessions, fetching every image twice immediately can starve
 * Safari/Telegram WebViews and leave cards black until a navigation remounts
 * them. This keeps the first visible load native/high-priority, then fills the
 * IndexedDB cache in the background for the next visit/back navigation.
 */
export function scheduleWarmCache(url: string, delayMs = 4000): void {
  if (typeof window === "undefined") return;
  if (!isMediaCacheEnabled()) return;
  if (!isCacheableMediaUrl(url)) return;
  if (warmInflight.has(url) || scheduledWarm.has(url)) return;
  if (cachedIndex.has(indexKey(url))) return;


  const run = () => {
    scheduledWarm.delete(url);
    const idle = (window as any).requestIdleCallback as ((cb: () => void, opts?: { timeout?: number }) => number) | undefined;
    if (typeof idle === "function") {
      idle(() => void warmCache(url), { timeout: 2500 });
    } else {
      void warmCache(url);
    }
  };

  const timer = window.setTimeout(run, delayMs);
  scheduledWarm.set(url, timer);
}

/**
 * Resolve a remote URL to a cached object URL.
 * Returns the original URL if caching fails for any reason.
 */
export async function resolveCachedUrl(url: string): Promise<string> {
  if (!BLOB_LAYER_ENABLED) return url;
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return url;
  const cached = inflight.get(url);
  if (cached) return cached;

  const p = (async () => {
    try {
      const entry = await getEntry(url);
      if (entry && Date.now() - entry.createdAt < MAX_AGE_MS) {
        void touch(url);
        return makeObjectUrl(url, entry.blob);
      }
      const res = await fetch(url, { mode: "cors", credentials: "omit", cache: "force-cache" });
      if (!res.ok) return url;
      const blob = await res.blob();
      const size = blob.size;
      if (size > 0 && size < MAX_BYTES / 2) {
        await evictIfNeeded(size);
        await putEntry({
          url,
          blob,
          size,
          createdAt: Date.now(),
          lastUsed: Date.now(),
        }).catch(() => {});
      }
      return makeObjectUrl(url, blob);
    } catch {
      return url;
    } finally {
      inflight.delete(url);
    }
  })();

  inflight.set(url, p);
  return p;
}

/** Optional: clear everything (e.g. from a debug action). */
export async function clearMediaCache(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const t = tx(db, "readwrite");
      t.objectStore(STORE).clear();
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
    for (const u of objectUrls.values()) URL.revokeObjectURL(u);
    objectUrls.clear();
  } catch {
    /* ignore */
  }
}

export type MediaCacheCategory = "images" | "videos" | "other" | "categoryIcons" | "banner" | "products";

export type MediaCacheStats = {
  totalBytes: number;
  totalCount: number;
  byCategory: Record<MediaCacheCategory, { bytes: number; count: number }>;
  oldest: number | null;
  newest: number | null;
};


function categorizeFromType(type: string, url: string): MediaCacheCategory {
  const t = (type || "").toLowerCase();
  if (t.startsWith("image/")) return "images";
  if (t.startsWith("video/")) return "videos";
  if (!t) {
    const clean = url.split("?")[0].toLowerCase();
    if (/\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/.test(clean)) return "images";
    if (/\.(mp4|webm|mov|m4v|ogv)$/.test(clean)) return "videos";
  }
  return "other";
}

/**
 * Statistiques réelles : entrées de la Cache Storage (`pm-*`, dont le cache du
 * Service Worker) + reliquat éventuel de l'ancienne base IndexedDB.
 */
export async function getMediaCacheStats(): Promise<MediaCacheStats> {
  const stats: MediaCacheStats = {
    totalBytes: 0,
    totalCount: 0,
    byCategory: {
      images: { bytes: 0, count: 0 },
      videos: { bytes: 0, count: 0 },
      other: { bytes: 0, count: 0 },
      categoryIcons: { bytes: 0, count: 0 },
      banner: { bytes: 0, count: 0 },
      products: { bytes: 0, count: 0 },
    },
    oldest: null,
    newest: null,
  };

  const add = (cat: MediaCacheCategory, size: number, at?: number) => {
    stats.totalBytes += size;
    stats.totalCount += 1;
    stats.byCategory[cat].bytes += size;
    stats.byCategory[cat].count += 1;
    if (at) {
      if (stats.oldest === null || at < stats.oldest) stats.oldest = at;
      if (stats.newest === null || at > stats.newest) stats.newest = at;
    }
  };

  // 1) Cache Storage
  try {
    if (cacheStorageAvailable()) {
      const names = (await caches.keys()).filter((n) => n.startsWith(KNOWN_CACHE_PREFIX));
      for (const name of names) {
        const cache = await caches.open(name);
        const reqs = await cache.keys();
        for (const req of reqs) {
          if (req.url.includes("__pm_flag")) continue;
          const res = await cache.match(req, { ignoreVary: true });
          if (!res) continue;
          const size = await responseSize(res);
          const dateHeader = res.headers.get("date");
          const at = dateHeader ? Date.parse(dateHeader) || undefined : undefined;
          add(req.url.includes("pmprod=") ? "products" : req.url.includes("pmban=") ? "banner" : req.url.includes("pmcat=") ? "categoryIcons" : categorizeFromType(res.headers.get("content-type") || "", req.url), size, at);
        }
      }
    }
  } catch {
    /* ignore */
  }

  // 2) Ancienne couche IndexedDB (reliquat)
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const req = tx(db, "readonly").objectStore(STORE).openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return resolve();
        const e = cur.value as Entry;
        add(categorizeFromType(e.blob?.type || "", e.url || ""), e.size || 0, e.createdAt);
        cur.continue();
      };
      req.onerror = () => resolve();
    });
  } catch {
    /* ignore */
  }

  return stats;
}

/** Approximate size of localStorage in bytes (UTF-16, 2 bytes/char). */
export function getLocalStorageBytes(): number {
  try {
    if (typeof localStorage === "undefined") return 0;
    let total = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const v = localStorage.getItem(k) || "";
      total += (k.length + v.length) * 2;
    }
    return total;
  } catch {
    return 0;
  }
}

/** Approximate quota / usage from Storage Manager API. */
export async function getStorageEstimate(): Promise<{ usage: number; quota: number }> {
  try {
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      return { usage: e.usage || 0, quota: e.quota || 0 };
    }
  } catch {
    /* ignore */
  }
  return { usage: 0, quota: 0 };
}

/** Supprime TOUS les caches médias/ressources de l'app (sans progression). */
export async function purgeAllMediaCaches(): Promise<void> {
  try {
    if (cacheStorageAvailable()) {
      const names = (await caches.keys()).filter((n) => n.startsWith(KNOWN_CACHE_PREFIX));
      await Promise.all(names.map((n) => caches.delete(n)));
    }
  } catch {
    /* ignore */
  }
  try {
    await clearMediaCache();
  } catch {
    /* ignore */
  }
  for (const u of objectUrls.values()) URL.revokeObjectURL(u);
  objectUrls.clear();
  cachedIndex.clear();
  missIndex.clear();
  indexHydrated = null;

}

/**
 * Vide le cache média (Cache Storage + ancienne base IndexedDB) en rapportant
 * la progression (0..1) pour la barre de l'écran « Données et stockage ».
 */
export async function clearMediaCacheWithProgress(
  onProgress?: (ratio: number, done: number, total: number) => void
): Promise<void> {
  try {
    type Job = { cacheName: string; request: Request } | { idbKey: string };
    const jobs: Job[] = [];

    if (cacheStorageAvailable()) {
      const names = (await caches.keys()).filter((n) => n.startsWith(KNOWN_CACHE_PREFIX));
      for (const name of names) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) jobs.push({ cacheName: name, request: req });
      }
    }

    let db: IDBDatabase | null = null;
    try {
      db = await openDB();
      const keys: string[] = await new Promise((resolve) => {
        const r = tx(db as IDBDatabase, "readonly").objectStore(STORE).getAllKeys();
        r.onsuccess = () => resolve((r.result as IDBValidKey[]).map(String));
        r.onerror = () => resolve([]);
      });
      for (const k of keys) jobs.push({ idbKey: k });
    } catch {
      db = null;
    }

    const total = jobs.length;
    onProgress?.(total === 0 ? 1 : 0, 0, total);

    let done = 0;
    const batchSize = Math.max(1, Math.ceil(total / 50));
    for (let i = 0; i < jobs.length; i += batchSize) {
      const slice = jobs.slice(i, i + batchSize);
      await Promise.all(
        slice.map(async (job) => {
          try {
            if ("request" in job) {
              const cache = await caches.open(job.cacheName);
              await cache.delete(job.request);
            } else if (db) {
              await new Promise<void>((resolve) => {
                const t = tx(db as IDBDatabase, "readwrite");
                t.objectStore(STORE).delete(job.idbKey);
                t.oncomplete = () => resolve();
                t.onerror = () => resolve();
              });
            }
          } catch {
            /* ignore */
          }
        }),
      );
      done += slice.length;
      onProgress?.(done / total, done, total);
      await new Promise((r) => setTimeout(r, 0));
    }

    try {
      if (cacheStorageAvailable()) {
        const names = (await caches.keys()).filter((n) => n.startsWith(KNOWN_CACHE_PREFIX));
        await Promise.all(names.map((n) => caches.delete(n)));
      }
    } catch {
      /* ignore */
    }

    for (const u of objectUrls.values()) URL.revokeObjectURL(u);
    objectUrls.clear();
    cachedIndex.clear();
    missIndex.clear();
    indexHydrated = null;

  } catch {
    /* ignore */
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 o";
  const units = ["o", "Ko", "Mo", "Go", "To"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value < 10 && i > 0 ? value.toFixed(1) : Math.round(value)} ${units[i]}`;
}

/**
 * Purge unique des blobs stockés par l'ancienne couche IndexedDB (désormais
 * inutilisés : le Service Worker et le cache HTTP prennent le relais).
 */
export async function purgeLegacyBlobCache(): Promise<void> {
  if (BLOB_LAYER_ENABLED) return;
  try {
    if (localStorage.getItem("pm_media_blob_purged_v1")) return;
    localStorage.setItem("pm_media_blob_purged_v1", "1");
  } catch {
    return;
  }
  try {
    await clearMediaCache();
  } catch {
    /* ignore */
  }
}
