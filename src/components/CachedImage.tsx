import { ImgHTMLAttributes } from "react";
import { useCachedMedia } from "@/hooks/useCachedMedia";

type Props = ImgHTMLAttributes<HTMLImageElement> & { src: string };

/**
 * Drop-in <img> replacement that serves from IndexedDB cache when possible.
 * Falls back transparently to the original src on any cache failure.
 */
const CachedImage = ({ src, ...rest }: Props) => {
  const resolved = useCachedMedia(src) || src;
  return <img src={resolved} {...rest} />;
};

export default CachedImage;
