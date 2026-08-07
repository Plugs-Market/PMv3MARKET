import { useState, useRef, useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import CachedImage from "@/components/CachedImage";
import { optimizedStorageUrl } from "@/lib/supabaseImage";

interface ProductImageCarouselProps {
  images: string[];
  alt: string;
  /** Parallel array: which variant group each image is assigned to (or "" for none/all). */
  groupIds?: string[];
  /** Currently selected variant group id, or null to show all. */
  selectedGroupId?: string | null;
}

const ProductImageCarousel = ({ images, alt, groupIds, selectedGroupId }: ProductImageCarouselProps) => {
  const filtered = images;
  const [idx, setIdx] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const total = filtered.length;
  const lastGroupRef = useRef<string | null | undefined>(selectedGroupId);

  // Auto-jump only when the user actually changes the selected variant group
  useEffect(() => {
    if (lastGroupRef.current === selectedGroupId) return;
    lastGroupRef.current = selectedGroupId;
    if (!selectedGroupId || !groupIds || groupIds.length === 0) return;
    const targetIdx = groupIds.findIndex((g) => g === selectedGroupId);
    if (targetIdx >= 0) setIdx(targetIdx);
  }, [selectedGroupId, groupIds]);

  const go = (next: number) => {
    if (total === 0) return;
    setIdx(((next % total) + total) % total);
  };

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    if (Math.abs(dx) > 40) go(idx + (dx < 0 ? 1 : -1));
    touchStartX.current = null;
  };

  return (
    <div className="relative w-full aspect-square overflow-hidden bg-secondary" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div
        className="flex h-full transition-transform duration-300 ease-out"
        style={{ transform: `translateX(-${idx * 100}%)` }}
      >
        {filtered.map((src, i) => (
          <CachedImage
            key={`${src}-${i}`}
            src={optimizedStorageUrl(src, { width: 900, height: 900, quality: 78, resize: "cover" })}
            fallbackSrc={src}
            alt={`${alt} ${i + 1}/${total}`}
            className="w-full h-full object-cover shrink-0"
            draggable={false}
            loading="lazy"
          />
        ))}
      </div>

      {total > 1 && (
        <>
          <button
            type="button"
            onClick={() => go(idx - 1)}
            aria-label="Image précédente"
            className="absolute left-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-background/70 backdrop-blur-sm border border-border flex items-center justify-center text-foreground hover:bg-background"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            onClick={() => go(idx + 1)}
            aria-label="Image suivante"
            className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-background/70 backdrop-blur-sm border border-border flex items-center justify-center text-foreground hover:bg-background"
          >
            <ChevronRight size={18} />
          </button>

          <div className="absolute bottom-3 left-0 right-0 flex items-center justify-center gap-1.5">
            {filtered.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setIdx(i)}
                aria-label={`Aller à l'image ${i + 1}`}
                className={`h-1.5 rounded-full transition-all ${i === idx ? "w-6 bg-primary" : "w-1.5 bg-background/70"}`}
              />
            ))}
          </div>

          <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-background/70 backdrop-blur-sm text-[11px] font-medium text-foreground border border-border">
            {idx + 1}/{total}
          </span>
        </>
      )}
    </div>
  );
};

export default ProductImageCarousel;
