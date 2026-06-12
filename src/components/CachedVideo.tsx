import { VideoHTMLAttributes, forwardRef, useEffect, useState } from "react";
import { peekCachedUrl, warmCache } from "@/lib/mediaCache";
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
  const [effectiveSrc] = useState(() => peekCachedUrl(src) || src);
  const [autoPoster, setAutoPoster] = useState<string | undefined>(() => posterProp || getCachedPoster(src) || getDerivedVideoPosterUrl(src));

  useEffect(() => {
    if (!src) return;
    void warmCache(src);
    const derivedPoster = getDerivedVideoPosterUrl(src);
    setAutoPoster(posterProp || getCachedPoster(src) || derivedPoster);
    if (derivedPoster) void warmCache(derivedPoster);
    if (!posterProp && !derivedPoster && !getCachedPoster(src)) {
      void extractVideoPoster(src).then((p) => { if (p) setAutoPoster(p); });
    }
  }, [src, posterProp]);

  return <video ref={ref} src={effectiveSrc} poster={posterProp || autoPoster} {...rest} />;
});
CachedVideo.displayName = "CachedVideo";

export default CachedVideo;
