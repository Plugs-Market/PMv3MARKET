import { ImgHTMLAttributes, useEffect, useRef, useState } from "react";
import { peekCachedUrl, scheduleWarmCache, discardCachedObjectUrl, getCachedUrlFromDisk } from "@/lib/mediaCache";

type Props = ImgHTMLAttributes<HTMLImageElement> & {
  src: string;
  fallbackSrc?: string;
  /**
   * Lit d'abord le cache disque de l'appareil (IndexedDB) avant toute requête
   * réseau : une image déjà vue lors d'une visite précédente n'est jamais
   * retéléchargée. Réservé aux petites images (icônes de catégories…).
   */
  diskFirst?: boolean;
};

const DISK_TIMEOUT_MS = 250;

/**
 * Drop-in <img> replacement that serves from IndexedDB cache when available.
 * - Picks the src ONCE (blob: if already cached, otherwise the original URL).
 * - Warms the cache in the background so the NEXT mount can serve the blob instantly.
 */
const CachedImage = ({ src, fallbackSrc, onError, diskFirst, ...rest }: Props) => {
  const [resolved, setResolved] = useState<string>(() => peekCachedUrl(src) || (diskFirst ? "" : src));
  const fallbackTriedRef = useRef(false);
  const loadHandledRef = useRef(false);

  useEffect(() => {
    fallbackTriedRef.current = false;
    loadHandledRef.current = false;
    const mem = peekCachedUrl(src);
    if (mem || !diskFirst) {
      setResolved(mem || src);
      return;
    }
    let done = false;
    const finish = (url: string) => {
      if (done) return;
      done = true;
      setResolved(url);
    };
    const timer = setTimeout(() => finish(src), DISK_TIMEOUT_MS);
    void getCachedUrlFromDisk(src)
      .then((blob) => finish(blob || src))
      .catch(() => finish(src))
      .finally(() => clearTimeout(timer));
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [src, diskFirst]);

  return (
    <img
      src={resolved || undefined}
      {...rest}
      onLoad={(e) => {
        if (!loadHandledRef.current && resolved && !resolved.startsWith("blob:")) {
          loadHandledRef.current = true;
          scheduleWarmCache(src, diskFirst ? 800 : undefined);
        }
        rest.onLoad?.(e);
      }}
      onError={(e) => {
        if (!resolved) return;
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
