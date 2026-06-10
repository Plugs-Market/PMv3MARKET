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
      setEffective(undefined);
      return;
    }

    const cached = peekCachedUrl(url);
    // Always fall back to the original URL synchronously so the media renders
    // immediately even on first visit; we'll upgrade to the blob URL once ready.
    setEffective(cached || url);

    if (cached) return;

    let cancelled = false;
    resolveCachedUrl(url).then((resolved) => {
      if (!cancelled && resolved) setEffective(resolved);
    });

    return () => { cancelled = true; };
  }, [url]);

  return effective;
}
