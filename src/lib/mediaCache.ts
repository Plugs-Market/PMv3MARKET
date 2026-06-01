/**
 * IndexedDB-backed cache for remote images & videos.
 * - Stores Blobs keyed by URL
 * - LRU eviction with a soft quota (default 200 MB)
 * - Entries older than MAX_AGE_MS are considered stale and refetched
 * - Fully optional: any failure falls back transparently to the original URL
 */

const DB_NAME = "media-cache-v1";
const STORE = "blobs";
const META = "meta";
const MAX_BYTES = 200 * 1024 * 1024; // 200 MB
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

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

const inflight = new Map<string, Promise<string>>();
const objectUrls = new Map<string, string>();

function makeObjectUrl(url: string, blob: Blob): string {
  const existing = objectUrls.get(url);
  if (existing) return existing;
  const obj = URL.createObjectURL(blob);
  objectUrls.set(url, obj);
  return obj;
}

/**
 * Resolve a remote URL to a cached object URL.
 * Returns the original URL if caching fails for any reason.
 */
export async function resolveCachedUrl(url: string): Promise<string> {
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
      const res = await fetch(url, { mode: "cors", credentials: "omit" });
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
