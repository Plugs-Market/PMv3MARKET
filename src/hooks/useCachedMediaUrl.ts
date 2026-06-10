import { useState, useEffect } from "react";
import { peekCachedUrl, resolveCachedUrl } from "@/lib/mediaCache";

/**
 * React hook that returns a cached blob URL synchronously when available,
 * otherwise the original URL, then swaps to the blob URL once resolved.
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
      setEffective(url ?? undefined);
      return;
    }

    const cached = peekCachedUrl(url);
    if (cached) {
      setEffective(cached);
      return;
    }

    let cancelled = false;
    resolveCachedUrl(url).then((resolved) => {
      if (!cancelled) setEffective(resolved);
    });

    return () => { cancelled = true; };
  }, [url]);

  return effective;
}
