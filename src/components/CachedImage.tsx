import { ImgHTMLAttributes, useEffect, useRef, useState } from "react";
import { peekCachedUrl, scheduleWarmCache, discardCachedObjectUrl } from "@/lib/mediaCache";

type Props = ImgHTMLAttributes<HTMLImageElement> & { src: string; fallbackSrc?: string };

/**
 * Drop-in <img> replacement that serves from IndexedDB cache when available.
 * - Picks the src ONCE on mount (blob: if already cached, otherwise the original URL).
 * - Warms the cache in the background so the NEXT mount can serve the blob instantly.
 * - Never swaps src after mount → no broken-image flash during navigation/refresh.
 */
const CachedImage = ({ src, fallbackSrc, onError, ...rest }: Props) => {
  const [resolved, setResolved] = useState<string>(() => peekCachedUrl(src) || src);
  const fallbackTriedRef = useRef(false);
  const loadHandledRef = useRef(false);

  useEffect(() => {
    fallbackTriedRef.current = false;
    loadHandledRef.current = false;
    setResolved(peekCachedUrl(src) || src);
  }, [src]);

  return (
    <img
      src={resolved}
      {...rest}
      onLoad={(e) => {
        if (!loadHandledRef.current) {
          loadHandledRef.current = true;
          scheduleWarmCache(src);
        }
        rest.onLoad?.(e);
      }}
      onError={(e) => {
        // If a stale blob: URL fails (e.g. revoked across sessions), drop it
        // and fall back to the original URL for this element.
        if (resolved.startsWith("blob:")) {
          discardCachedObjectUrl(src);
          (e.currentTarget as HTMLImageElement).src = src;
        } else if (fallbackSrc && fallbackSrc !== resolved && !fallbackTriedRef.current) {
          fallbackTriedRef.current = true;
          setResolved(fallbackSrc);
          (e.currentTarget as HTMLImageElement).src = fallbackSrc;
        }
        onError?.(e);
      }}
    />
  );
};

export default CachedImage;
