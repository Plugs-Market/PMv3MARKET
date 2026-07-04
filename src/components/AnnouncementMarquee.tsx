import { useEffect, useMemo, useRef, useState } from "react";
import { Megaphone } from "lucide-react";
import { markdownUser } from "@/lib/markdownUser";
import type { HomeAnnouncement } from "@/components/AdminHomePageConfig";

interface Props {
  items: HomeAnnouncement[];
  bgColor?: string | null;
  textColor?: string | null;
}

/**
 * Bannière défilante d'annonces (marquee).
 * - Défile automatiquement de droite à gauche via CSS keyframes.
 * - Au clic/pointer down, l'animation se met en pause.
 * - L'utilisateur peut faire glisser pour avancer/reculer manuellement dans les messages.
 * - Boucle infinie : le contenu est dupliqué et l'offset est modulo la moitié de la largeur.
 */
const AnnouncementMarquee = ({ items, bgColor, textColor }: Props) => {
  const enabled = useMemo(() => items.filter((a) => a.enabled && a.text.trim()), [items]);

  const trackRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const dragState = useRef({
    startX: 0,
    startOffset: 0,
    halfWidth: 0,
    moved: false,
  });
  const offsetRef = useRef(0);

  if (enabled.length === 0) return null;

  const separator = `<span class="mx-6 text-primary/60">◆</span>`;
  const html = enabled
    .map((a) => markdownUser(a.text).replace(/<br\s*\/?>/g, " "))
    .join(separator);

  const totalLen = enabled.reduce((n, a) => n + a.text.length, 0);
  const duration = Math.max(18, Math.min(90, Math.round(totalLen / 6)));

  const hasCustomBg = !!bgColor;
  const wrapperStyle: React.CSSProperties = hasCustomBg ? { backgroundColor: bgColor as string } : {};
  const textStyle: React.CSSProperties = textColor ? { color: textColor } : {};
  const labelStyle: React.CSSProperties = textColor
    ? { color: textColor, backgroundColor: "rgba(0,0,0,0.15)" }
    : {};

  const applyOffset = (px: number) => {
    const track = trackRef.current;
    if (!track) return;
    const half = dragState.current.halfWidth || track.scrollWidth / 2;
    // wrap into [-half, 0] for seamless loop
    let x = px % half;
    if (x > 0) x -= half;
    offsetRef.current = x;
    track.style.transform = `translateX(${x}px)`;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const track = trackRef.current;
    if (!track) return;
    // Capture current animated position to resume from it
    const rect = track.getBoundingClientRect();
    const parentRect = track.parentElement!.getBoundingClientRect();
    const currentX = rect.left - parentRect.left;
    dragState.current.halfWidth = track.scrollWidth / 2;
    dragState.current.startX = e.clientX;
    dragState.current.startOffset = currentX;
    dragState.current.moved = false;
    offsetRef.current = currentX;
    // Freeze animation by switching to manual transform
    track.style.animationPlayState = "paused";
    track.style.animation = "none";
    track.style.transform = `translateX(${currentX}px)`;
    setDragging(true);
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - dragState.current.startX;
    if (Math.abs(dx) > 3) dragState.current.moved = true;
    // Drag faster than natural scroll: multiplier 1.8
    applyOffset(dragState.current.startOffset + dx * 1.8);
  };

  const endDrag = (e: React.PointerEvent) => {
    if (!dragging) return;
    setDragging(false);
    const track = trackRef.current;
    if (!track) return;
    try {
      (e.target as Element).releasePointerCapture?.(e.pointerId);
    } catch { /* ignore */ }
    // Resume CSS animation from the current offset
    const half = dragState.current.halfWidth || track.scrollWidth / 2;
    const current = offsetRef.current;
    // Compute negative delay so animation continues from current position
    // Animation goes from 0 to -50% (i.e. -half) over `duration` seconds
    const progress = Math.min(1, Math.max(0, -current / half));
    const delay = -progress * duration;
    track.style.transform = "";
    track.style.animation = "";
    track.style.animationName = "announcement-marquee";
    track.style.animationDuration = `${duration}s`;
    track.style.animationTimingFunction = "linear";
    track.style.animationIterationCount = "infinite";
    track.style.animationDelay = `${delay}s`;
    track.style.animationPlayState = "running";
  };

  // Prevent click navigation on links if user dragged
  const onClickCapture = (e: React.MouseEvent) => {
    if (dragState.current.moved) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return (
    <div
      className={`relative overflow-hidden border-y border-primary/25 ${
        hasCustomBg ? "" : "bg-gradient-to-r from-primary/10 via-accent/10 to-primary/10"
      }`}
      style={wrapperStyle}
      role="region"
      aria-label="Annonces"
    >
      <div className="flex items-center">
        <div
          className={`shrink-0 flex items-center gap-1.5 px-3 py-2 border-r border-primary/25 z-10 ${
            hasCustomBg ? "" : "bg-primary/15"
          }`}
          style={labelStyle}
        >
          <Megaphone size={14} style={textStyle} className={textColor ? "" : "text-primary"} />
          <span
            className={`text-[11px] font-bold uppercase tracking-wider ${textColor ? "" : "text-primary"}`}
            style={textStyle}
          >
            Infos
          </span>
        </div>
        <div
          ref={viewportRef}
          className="flex-1 overflow-hidden touch-pan-y select-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onClickCapture={onClickCapture}
          style={{ cursor: dragging ? "grabbing" : "grab" }}
        >
          <div
            ref={trackRef}
            className="flex whitespace-nowrap will-change-transform announcement-marquee-track"
            style={{ animationDuration: `${duration}s` }}
          >
            <div
              className={`px-6 py-2 text-sm ${textColor ? "" : "text-foreground/90"}`}
              style={textStyle}
              dangerouslySetInnerHTML={{ __html: html }}
            />
            <div
              className={`px-6 py-2 text-sm ${textColor ? "" : "text-foreground/90"}`}
              style={textStyle}
              aria-hidden="true"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </div>
        </div>
      </div>
      <style>{`
        @keyframes announcement-marquee {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        .announcement-marquee-track {
          animation-name: announcement-marquee;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
        }
        .announcement-marquee-track:hover { animation-play-state: paused; }
      `}</style>
    </div>
  );
};

export default AnnouncementMarquee;
