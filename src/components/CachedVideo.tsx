import { VideoHTMLAttributes, forwardRef, useEffect, useState } from "react";
import { getCachedUrlFromDisk, peekCachedUrl, preloadNativeMedia, scheduleWarmCache, warmCacheAfterNativeLoad } from "@/lib/mediaCache";
import { extractVideoPoster, getCachedPoster, getDerivedVideoPosterUrl } from "@/lib/videoPoster";

type Props = VideoHTMLAttributes<HTMLVideoElement> & { src: string };

/**
 * Drop-in <video> replacement that:
 *  - serves blob URLs from IndexedDB cache when available (sync) so repeat
 *    visits don't refetch;
 *  - auto-extracts a first-frame poster so users see a thumbnail instead of
 *    a black box before they hit play.
 */
const CachedVideo = forwardRef<HTMLVideoElement, Props>(({ src, poster: posterProp, ...rest }, ref) => {
  const [effectiveSrc, setEffectiveSrc] = useState(() => peekCachedUrl(src) || src);
  const [autoPoster, setAutoPoster] = useState<string | undefined>(() => posterProp || getDerivedVideoPosterUrl(src) || getCachedPoster(src));

  useEffect(() => {
    if (!src) return;
    setEffectiveSrc(peekCachedUrl(src) || src);
    preloadNativeMedia(src);
    let cancelled = false;
    void getCachedUrlFromDisk(src).then((cachedUrl) => {
      if (!cancelled && cachedUrl) setEffectiveSrc(cachedUrl);
    });
    scheduleWarmCache(src, 6000);
    const derivedPoster = posterProp || getDerivedVideoPosterUrl(src);
    const cached = getCachedPoster(src);
    if (derivedPoster) {
      setAutoPoster(derivedPoster);
      const img = new Image();
      img.onload = () => setAutoPoster(derivedPoster);
      img.onerror = () => void extractVideoPoster(src).then((p) => setAutoPoster(p || undefined));
      img.src = derivedPoster;
    } else {
      setAutoPoster(cached);
      if (!cached) void extractVideoPoster(src).then((p) => { if (p) setAutoPoster(p); });
    }
    return () => { cancelled = true; };
  }, [src, posterProp]);

  return (
    <video
      ref={ref}
      src={effectiveSrc}
      poster={autoPoster}
      {...rest}
      onLoadedData={(event) => {
        warmCacheAfterNativeLoad(src, 1200);
        rest.onLoadedData?.(event);
      }}
    />
  );
});
CachedVideo.displayName = "CachedVideo";

export default CachedVideo;
