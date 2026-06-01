import { ImgHTMLAttributes, useEffect, useState } from "react";
import { peekCachedUrl, warmCache, discardCachedObjectUrl } from "@/lib/mediaCache";

type Props = ImgHTMLAttributes<HTMLImageElement> & { src: string };

/**
 * Drop-in <img> replacement that serves from IndexedDB cache when available.
 * - Picks the src ONCE on mount (blob: if already cached, otherwise the original URL).
 * - Warms the cache in the background so the NEXT mount can serve the blob instantly.
 * - Never swaps src after mount → no broken-image flash during navigation/refresh.
 */
const CachedImage = ({ src, onError, ...rest }: Props) => {
  const [resolved] = useState<string>(() => peekCachedUrl(src) || src);

  useEffect(() => {
    if (!src) return;
    void warmCache(src);
  }, [src]);

  return (
    <img
      src={resolved}
      {...rest}
      onError={(e) => {
        // If a stale blob: URL fails (e.g. revoked across sessions), drop it
        // and fall back to the original URL for this element.
        if (resolved.startsWith("blob:")) {
          discardCachedObjectUrl(src);
          (e.currentTarget as HTMLImageElement).src = src;
        }
        onError?.(e);
      }}
    />
  );
};

export default CachedImage;
