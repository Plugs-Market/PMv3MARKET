import { VideoHTMLAttributes, forwardRef, useEffect, useState } from "react";
import { peekCachedUrl, warmCache } from "@/lib/mediaCache";
import { extractVideoPoster, getCachedPoster } from "@/lib/videoPoster";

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
  const [autoPoster, setAutoPoster] = useState<string | undefined>(() => posterProp || getCachedPoster(src));

  useEffect(() => {
    if (!src) return;
    setEffectiveSrc(peekCachedUrl(src) || src);
    void warmCache(src);
    const cached = getCachedPoster(src);
    if (posterProp) {
      setAutoPoster(posterProp);
      const img = new Image();
      img.onload = () => setAutoPoster(posterProp);
      img.onerror = () => void extractVideoPoster(src).then((p) => setAutoPoster(p || undefined));
      img.src = posterProp;
      return;
    }
    setAutoPoster(cached);
    if (!cached) void extractVideoPoster(src).then((p) => { if (p) setAutoPoster(p); });
  }, [src, posterProp]);

  return <video ref={ref} src={effectiveSrc} poster={autoPoster} {...rest} />;
});
CachedVideo.displayName = "CachedVideo";

export default CachedVideo;
