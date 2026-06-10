import { VideoHTMLAttributes, forwardRef, useEffect, useState } from "react";
import { peekCachedUrl, resolveCachedUrl, warmCache } from "@/lib/mediaCache";

type Props = VideoHTMLAttributes<HTMLVideoElement> & { src: string };

/**
 * Drop-in <video> replacement that serves blob URLs from IndexedDB cache
 * when available, falling back to the original src during warm-up.
 *
 * On first visit the original URL plays while the blob is fetched in the
 * background; on subsequent visits the blob URL is used instantly, avoiding
 * any re-download and eliminating the network flash.
 */
const CachedVideo = forwardRef<HTMLVideoElement, Props>(({ src, ...rest }, ref) => {
  const [effectiveSrc, setEffectiveSrc] = useState(() => peekCachedUrl(src) || src);

  useEffect(() => {
    if (!src) return;

    // 1. Try synchronously first (instant if already warmed)
    const cached = peekCachedUrl(src);
    // Always ensure the original src is shown immediately as fallback,
    // then upgrade to the cached blob URL once available.
    setEffectiveSrc(cached || src);

    if (cached) return;

    // 2. Warm in background and swap to blob URL once ready
    let cancelled = false;
    resolveCachedUrl(src).then((url) => {
      if (!cancelled && url) setEffectiveSrc(url);
    });

    // 3. Also trigger the legacy warm path for backward compat
    void warmCache(src);

    return () => { cancelled = true; };
  }, [src]);

  return <video ref={ref} src={effectiveSrc} {...rest} />;
});
CachedVideo.displayName = "CachedVideo";

export default CachedVideo;
