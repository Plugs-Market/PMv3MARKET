import { useEffect, useState } from "react";
import { peekCachedUrl, scheduleWarmCache } from "@/lib/mediaCache";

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
    const cached = peekCachedUrl(src);
    setResolved(cached || src);
    if (!cached) scheduleWarmCache(src);
  }, [src]);

  return resolved;
}
