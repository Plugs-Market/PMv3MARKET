import { VideoHTMLAttributes, forwardRef, useEffect, useState } from "react";
import { peekCachedUrl, warmCache } from "@/lib/mediaCache";

type Props = VideoHTMLAttributes<HTMLVideoElement> & { src: string };

/**
 * Drop-in <video> replacement that serves blob URLs from IndexedDB cache
 * when available SYNCHRONOUSLY at mount, otherwise plays the original URL
 * and warms the cache in the background for the next visit.
 *
 * IMPORTANT: we never swap the src of a mounted <video> from network -> blob.
 * Hot-swapping interrupts playback and breaks autoplay (browser policy
 * requires a user gesture to resume), which made the header video appear
 * frozen/black after a cache refresh.
 */
const CachedVideo = forwardRef<HTMLVideoElement, Props>(({ src, ...rest }, ref) => {
  // Decide once, at mount, which URL to use. If the blob is already in the
  // in-memory object-URL map (peek = sync), use it; otherwise stick to the
  // original URL for this whole mount.
  const [effectiveSrc] = useState(() => peekCachedUrl(src) || src);

  useEffect(() => {
    if (!src) return;
    // Populate IndexedDB + object-URL map in background so the NEXT mount
    // can serve the blob instantly via peekCachedUrl(). Never swaps the
    // current element's src.
    void warmCache(src);
  }, [src]);

  return <video ref={ref} src={effectiveSrc} {...rest} />;
});
CachedVideo.displayName = "CachedVideo";

export default CachedVideo;
