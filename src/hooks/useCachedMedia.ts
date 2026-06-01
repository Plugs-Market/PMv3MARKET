import { useEffect, useState } from "react";
import { resolveCachedUrl } from "@/lib/mediaCache";

/**
 * Returns a (possibly object:) URL that is served from IndexedDB cache when available.
 * Falls back transparently to the original src if caching is unavailable or fails.
 */
export function useCachedMedia(src: string | null | undefined): string | undefined {
  const [resolved, setResolved] = useState<string | undefined>(src || undefined);

  useEffect(() => {
    if (!src) {
      setResolved(undefined);
      return;
    }
    let cancelled = false;
    // Show the original URL immediately so first paint isn't blocked.
    setResolved(src);
    resolveCachedUrl(src).then((u) => {
      if (!cancelled && u && u !== src) setResolved(u);
    });
    return () => {
      cancelled = true;
    };
  }, [src]);

  return resolved;
}
