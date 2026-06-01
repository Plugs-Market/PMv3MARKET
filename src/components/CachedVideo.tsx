import { VideoHTMLAttributes, forwardRef, useEffect } from "react";
import { warmCache } from "@/lib/mediaCache";

type Props = VideoHTMLAttributes<HTMLVideoElement> & { src: string };

/**
 * Drop-in <video> replacement that warms IndexedDB cache without swapping src.
 *
 * IMPORTANT: To avoid breaking the native <video> lifecycle (which throws
 * "Lecture impossible" if the src is swapped after the user pressed play),
 * iOS/TG Web Apps can reject replaying cached blob: URLs after navigation.
 * To preserve the existing player behavior, videos keep the original URL as
 * their playable source while the IndexedDB cache is warmed in background.
 */
const CachedVideo = forwardRef<HTMLVideoElement, Props>(({ src, ...rest }, ref) => {
  useEffect(() => {
    void warmCache(src);
  }, [src]);

  return <video ref={ref} src={src} {...rest} />;
});
CachedVideo.displayName = "CachedVideo";

export default CachedVideo;
