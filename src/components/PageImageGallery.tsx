import { useState } from "react";
import ImageLightbox from "@/components/ImageLightbox";
import CachedImage from "@/components/CachedImage";
import { optimizedStorageUrl } from "@/lib/supabaseImage";

interface Props {
  images: string[];
  alt?: string;
  align?: "left" | "center" | "right";
}

/**
 * Rendu d'un bloc "Image" du Page Builder :
 *  - 1 image  → affichage plein largeur, clic = popup plein écran
 *  - 2+ images → grille façon chat de groupe (2 ou 3 colonnes), clic = carrousel popup
 */
const PageImageGallery = ({ images, alt = "", align = "left" }: Props) => {
  const list = images.filter(Boolean);
  const [index, setIndex] = useState<number | null>(null);
  if (list.length === 0) return null;

  const alignClass = align === "center" ? "text-center" : align === "right" ? "text-right" : "text-left";

  if (list.length === 1) {
    return (
      <>
        <div className={alignClass}>
          <button type="button" onClick={() => setIndex(0)} className="inline-block w-full">
            <CachedImage
              src={optimizedStorageUrl(list[0], { width: 900, quality: 78, resize: "contain" })}
              fallbackSrc={list[0]}
              alt={alt}
              loading="lazy"
              className="inline-block w-full rounded-xl border border-border object-cover"
            />
          </button>
        </div>
        {index !== null && <ImageLightbox src={list[0]} onClose={() => setIndex(null)} />}
      </>
    );
  }

  const cols = list.length === 2 || list.length === 4 ? 2 : 3;

  return (
    <>
      <div className={`grid gap-1.5 ${cols === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
        {list.map((src, i) => (
          <button
            key={`${src}-${i}`}
            type="button"
            onClick={() => setIndex(i)}
            className="relative aspect-square overflow-hidden rounded-lg border border-border bg-card/60 active:scale-[0.99] transition-transform"
          >
            <CachedImage
              src={optimizedStorageUrl(src, { width: 500, height: 500, quality: 72, resize: "cover" })}
              fallbackSrc={src}
              alt={`${alt} ${i + 1}`}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </button>
        ))}
      </div>
      {index !== null && (
        <ImageLightbox images={list} initialIndex={index} onClose={() => setIndex(null)} />
      )}
    </>
  );
};

export default PageImageGallery;
