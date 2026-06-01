import { VideoHTMLAttributes, forwardRef, useEffect, useState } from "react";
import { peekCachedUrl, warmCache } from "@/lib/mediaCache";

type Props = VideoHTMLAttributes<HTMLVideoElement> & { src: string };

/**
 * Drop-in <video> replacement that serves from IndexedDB cache when possible.
 *
 * IMPORTANT: To avoid breaking the native <video> lifecycle (which throws
 * "Lecture impossible" if the src is swapped after the user pressed play),
 * we pick the src ONCE on mount:
 *   - if a blob URL is already warm in memory, use it immediately
 *   - otherwise stick with the original network URL for the whole lifetime
 *     and just warm the cache in the background for the NEXT mount.
 */
const CachedVideo = forwardRef<HTMLVideoElement, Props>(({ src, ...rest }, ref) => {
  const [resolved] = useState<string>(() => peekCachedUrl(src) || src);

  useEffect(() => {
    if (resolved === src) {
      // Original URL is in use — warm the cache for next time without swapping.
      void warmCache(src);
    }
  }, [src, resolved]);

  return <video ref={ref} src={resolved} {...rest} />;
});
CachedVideo.displayName = "CachedVideo";

export default CachedVideo;
