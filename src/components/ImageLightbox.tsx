import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

interface ImageLightboxProps {
  src?: string;
  images?: string[];
  initialIndex?: number;
  onClose: () => void;
}

const ImageLightbox = ({ src, images, initialIndex = 0, onClose }: ImageLightboxProps) => {
  const list = images && images.length > 0 ? images : src ? [src] : [];
  const [index, setIndex] = useState(Math.min(Math.max(initialIndex, 0), Math.max(list.length - 1, 0)));
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const touchDx = useRef(0);
  const [dragX, setDragX] = useState(0);
  const [animating, setAnimating] = useState(false);

  const count = list.length;
  const canPrev = index > 0;
  const canNext = index < count - 1;

  const go = (dir: -1 | 1) => {
    setIndex((i) => Math.min(Math.max(i + dir, 0), count - 1));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && canPrev) go(-1);
      else if (e.key === "ArrowRight" && canNext) go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canPrev, canNext, onClose]);

  // Bloque le scroll de la page en arrière-plan tant que la popup est ouverte
  useEffect(() => {
    const body = document.body;
    const scrollY = window.scrollY;
    const prev = {
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      overflow: body.style.overflow,
      touchAction: body.style.touchAction,
    };
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    body.style.overflow = "hidden";
    body.style.touchAction = "none";
    return () => {
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.width = prev.width;
      body.style.overflow = prev.overflow;
      body.style.touchAction = prev.touchAction;
      window.scrollTo({ top: scrollY, left: 0, behavior: "auto" });
    };
  }, []);

  if (count === 0) return null;

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    touchDx.current = 0;
    setAnimating(false);
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (touchStartX.current == null || touchStartY.current == null) return;
    const dx = e.touches[0].clientX - touchStartX.current;
    const dy = e.touches[0].clientY - touchStartY.current;
    if (Math.abs(dx) > Math.abs(dy)) {
      let nx = dx;
      if ((!canPrev && nx > 0) || (!canNext && nx < 0)) nx = nx * 0.25;
      touchDx.current = nx;
      setDragX(nx);
    }
  };
  const onTouchEnd = () => {
    const dx = touchDx.current;
    const threshold = 60;
    setAnimating(true);
    if (dx <= -threshold && canNext) {
      setIndex((i) => i + 1);
    } else if (dx >= threshold && canPrev) {
      setIndex((i) => i - 1);
    }
    setDragX(0);
    touchStartX.current = null;
    touchStartY.current = null;
    touchDx.current = 0;
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background/95 backdrop-blur-xs overflow-hidden touch-none overscroll-contain"
      onClick={onClose}
    >
      <button
        onClick={onClose}
        className="absolute top-4 right-4 z-10 p-2 rounded-full bg-card/80 text-foreground hover:bg-card transition"
        aria-label="Fermer"
      >
        <X size={22} />
      </button>

      {count > 1 && (
        <span className="absolute top-5 left-1/2 -translate-x-1/2 z-10 text-xs font-medium text-foreground/90 bg-card/70 backdrop-blur-xs px-3 py-1 rounded-full border border-border/40">
          {index + 1} / {count}
        </span>
      )}

      {count > 1 && canPrev && (
        <button
          onClick={(e) => { e.stopPropagation(); go(-1); }}
          className="hidden sm:flex absolute left-3 z-10 p-2 rounded-full bg-card/70 hover:bg-card text-foreground transition"
          aria-label="Précédent"
        >
          <ChevronLeft size={26} />
        </button>
      )}
      {count > 1 && canNext && (
        <button
          onClick={(e) => { e.stopPropagation(); go(1); }}
          className="hidden sm:flex absolute right-3 z-10 p-2 rounded-full bg-card/70 hover:bg-card text-foreground transition"
          aria-label="Suivant"
        >
          <ChevronRight size={26} />
        </button>
      )}

      <div
        className="relative w-full h-full overflow-hidden touch-none"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        <div
          className={`flex h-full w-full ${animating ? "transition-transform duration-300 ease-out" : ""}`}
          style={{ transform: `translateX(calc(${-index * 100}% + ${dragX}px))` }}
          onTransitionEnd={() => setAnimating(false)}
        >
          {list.map((url, i) => {
            const isVideo = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url);
            return (
              <div key={i} className="shrink-0 w-full h-full flex items-center justify-center px-3">
                {isVideo ? (
                  <video
                    src={url}
                    controls
                    playsInline
                    className="max-w-[94vw] max-h-[85vh] rounded-xl object-contain border border-border shadow-lg select-none bg-black"
                  />
                ) : (
                  <img
                    src={url}
                    alt={`Média ${i + 1}`}
                    className="max-w-[94vw] max-h-[85vh] rounded-xl object-contain border border-border shadow-lg select-none"
                    draggable={false}
                    referrerPolicy="no-referrer"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default ImageLightbox;
