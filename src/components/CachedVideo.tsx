import { VideoHTMLAttributes, forwardRef } from "react";
import { useCachedMedia } from "@/hooks/useCachedMedia";

type Props = VideoHTMLAttributes<HTMLVideoElement> & { src: string };

/**
 * Drop-in <video> replacement that serves from IndexedDB cache when possible.
 * Falls back transparently to the original src on any cache failure.
 */
const CachedVideo = forwardRef<HTMLVideoElement, Props>(({ src, ...rest }, ref) => {
  const resolved = useCachedMedia(src) || src;
  return <video ref={ref} src={resolved} {...rest} />;
});
CachedVideo.displayName = "CachedVideo";

export default CachedVideo;
