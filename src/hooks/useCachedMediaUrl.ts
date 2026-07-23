import { useState, useEffect } from "react";
import { peekCachedUrl, scheduleWarmCache } from "@/lib/mediaCache";

/**
 * React hook that returns a cached blob URL synchronously when available,
 * otherwise the original URL. Cache warming is delayed so cold/private mobile
 * sessions do not download the same hero/product media twice before first paint.
 *
 * Usage:
 *   const src = useCachedMediaUrl(bannerUrl);
 *   <img src={src} /> or style={{ backgroundImage: `url(${src})` }}
 */
export function useCachedMediaUrl(url: string | null | undefined): string | undefined {
  const [effective, setEffective] = useState<string | undefined>(() => {
    if (!url) return url ?? undefined;
    return peekCachedUrl(url) || url;
  });

  useEffect(() => {
    if (!url) {
      setEffective(undefined);
      return;
    }

    const cached = peekCachedUrl(url);
    // Always keep the original URL synchronous so media renders immediately on
    // first visit. The local cache is warmed later in the background.
    setEffective(cached || url);

    if (!cached) scheduleWarmCache(url);
  }, [url]);

  return effective;
}
