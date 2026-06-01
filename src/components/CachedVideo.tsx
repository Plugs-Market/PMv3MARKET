import { VideoHTMLAttributes, forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { discardCachedObjectUrl, isUsingCachedObjectUrl, peekCachedUrl, warmCache } from "@/lib/mediaCache";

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
const CachedVideo = forwardRef<HTMLVideoElement, Props>(({ src, onError, ...rest }, ref) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [resolved, setResolved] = useState<string>(() => peekCachedUrl(src) || src);

  useImperativeHandle(ref, () => videoRef.current as HTMLVideoElement);

  useEffect(() => {
    if (resolved === src) {
      // Original URL is in use — warm the cache for next time without swapping.
      void warmCache(src);
    }
  }, [src, resolved]);

  const handleError: VideoHTMLAttributes<HTMLVideoElement>["onError"] = (event) => {
    if (isUsingCachedObjectUrl(src, resolved)) {
      discardCachedObjectUrl(src);
      setResolved(src);
      requestAnimationFrame(() => videoRef.current?.load());
      return;
    }
    onError?.(event);
  };

  return <video ref={videoRef} src={resolved} onError={handleError} {...rest} />;
});
CachedVideo.displayName = "CachedVideo";

export default CachedVideo;
