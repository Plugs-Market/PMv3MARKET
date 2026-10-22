import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

export type ViewerItem = { url: string; type: "image" | "video" };

const block = (e: React.SyntheticEvent) => e.preventDefault();
const guardStyle: React.CSSProperties = { WebkitTouchCallout: "none", userSelect: "none", WebkitUserSelect: "none" };

/** Visionneuse interne plein écran : aucun lien ouvert ni affiché. */
export default function MediaViewer({ items, index: start = 0, onClose }: { items: ViewerItem[]; index?: number; onClose: () => void }) {
  const [i, setI] = useState(start);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const startY = useRef<number | null>(null);
  const startX = useRef<number | null>(null);
  const [dy, setDy] = useState(0);
  const item = items[i];

  useEffect(() => {
    const w = window as any;
    const prevOverride = w.__tgBackButtonOverride;
    let closedByPop = false;
    history.pushState({ mediaViewer: true }, "");
    const onPop = () => { closedByPop = true; closeRef.current(); };
    w.__tgBackButtonOverride = () => history.back();
    window.addEventListener("popstate", onPop);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") history.back(); };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      w.__tgBackButtonOverride = prevOverride;
      document.body.style.overflow = prevOverflow;
      if (!closedByPop && history.state?.mediaViewer) history.back();
    };
  }, []);

  if (!item || typeof document === "undefined") return null;
  const close = () => history.back();
  const go = (d: number) => setI((v) => Math.min(Math.max(v + d, 0), items.length - 1));

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-background/95 backdrop-blur-md"
      style={{ ...guardStyle, paddingTop: "var(--app-safe-top, 0px)", paddingBottom: "var(--app-safe-bottom, 0px)", opacity: 1 - Math.min(Math.abs(dy) / 400, 0.6) }}
      onContextMenu={block}
      onTouchStart={(e) => { startY.current = e.touches[0].clientY; startX.current = e.touches[0].clientX; }}
      onTouchMove={(e) => { if (e.touches.length === 1 && startY.current != null) setDy(e.touches[0].clientY - startY.current); }}
      onTouchEnd={(e) => {
        const dx = startX.current != null ? e.changedTouches[0].clientX - startX.current : 0;
        if (Math.abs(dy) > 120) close();
        else if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
        setDy(0); startY.current = null; startX.current = null;
      }}
    >
      <div className="flex items-center justify-between px-4 py-3 shrink-0">
        <span className="text-sm text-muted-foreground">{items.length > 1 ? `${i + 1} / ${items.length}` : ""}</span>
        <button type="button" aria-label="Fermer" onClick={close} className="h-10 w-10 rounded-full bg-muted/60 flex items-center justify-center text-foreground">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="relative flex-1 min-h-0 flex items-center justify-center px-2" style={{ transform: `translateY(${dy}px)`, touchAction: "pinch-zoom" }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        {item.type === "video" ? (
          <video
            key={item.url} src={item.url} controls autoPlay playsInline
            controlsList="nodownload noremoteplayback" disablePictureInPicture disableRemotePlayback
            onContextMenu={block} className="max-h-full max-w-full rounded-xl"
          />
        ) : (
          <img key={item.url} src={item.url} alt="" draggable={false} onContextMenu={block} onDragStart={block} className="max-h-full max-w-full object-contain rounded-xl" style={guardStyle} />
        )}
        {i > 0 && <button type="button" aria-label="Précédent" onClick={() => go(-1)} className="absolute left-2 h-10 w-10 rounded-full bg-muted/60 flex items-center justify-center"><ChevronLeft className="h-5 w-5" /></button>}
        {i < items.length - 1 && <button type="button" aria-label="Suivant" onClick={() => go(1)} className="absolute right-2 h-10 w-10 rounded-full bg-muted/60 flex items-center justify-center"><ChevronRight className="h-5 w-5" /></button>}
      </div>
    </div>,
    document.body,
  );
}
