import { useState, useEffect } from "react";
import { peekCachedUrl, scheduleWarmCache, getCachedUrlFromDisk, warmCache } from "@/lib/mediaCache";

type CachedMediaUrlOptions = {
  /** Populate IndexedDB when the file is not already cached. */
  warm?: boolean;
  /** Delay before the background warm starts. */
  warmDelayMs?: number;
  /** Swap to blob: after a successful warm in the same session. */
  promoteAfterWarm?: boolean;
};

/**
 * React hook that returns a cached blob URL when available, otherwise the
 * original URL. On mount:
 *  1. Synchronously reads the in-memory object-URL map (instant for same-session hits).
 *  2. Asynchronously hits IndexedDB (fast, no network) to serve blobs cached
 *     during a previous session — this is what makes the hero banner stop
 *     redownloading on every visit.
 *  3. If nothing is cached, schedules a background warm so the NEXT visit is instant.
 */
export function useCachedMediaUrl(url: string | null | undefined, options: CachedMediaUrlOptions = {}): string | undefined {
  const { warm = true, warmDelayMs = 1500, promoteAfterWarm = true } = options;
  const [effective, setEffective] = useState<string | undefined>(() => {
    if (!url) return url ?? undefined;
    return peekCachedUrl(url) || url;
  });

  useEffect(() => {
    if (!url) {
      setEffective(undefined);
      return;
    }

    let cancelled = false;
    const memCached = peekCachedUrl(url);
    setEffective(memCached || url);

    if (memCached) return;

    // Try IndexedDB (async, no network). If a previous session cached the
    // asset, swap to the blob URL — the in-flight network request will
    // simply be ignored by the browser once <img>/<video> uses the blob.
    void getCachedUrlFromDisk(url).then((blobUrl) => {
      if (cancelled) return;
      if (blobUrl) {
        setEffective(blobUrl);
      } else if (warm) {
        // Not on disk either — warm quickly so the NEXT visit is instant.
        // Short delay lets first-paint media finish; no 15s stall like generic assets.
        scheduleWarmCache(url, warmDelayMs);
        if (!promoteAfterWarm) return;
        // Also kick a proper warm in case scheduleWarmCache was already queued elsewhere.
        void warmCache(url).then(() => {
          if (cancelled) return;
          const now = peekCachedUrl(url);
          if (now) setEffective(now);
        });
      }
    });

    return () => { cancelled = true; };
  }, [url, warm, warmDelayMs, promoteAfterWarm]);

  return effective;
}
