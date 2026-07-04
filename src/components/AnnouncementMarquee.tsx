import { useMemo } from "react";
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
 * - Affiche tous les messages actifs à la suite, séparés par un point neon.
 * - Boucle infiniment de droite à gauche via CSS keyframes.
 * - Rendu HTML via markdownUser (sécurisé + gras/italique/liens).
 */
const AnnouncementMarquee = ({ items, bgColor, textColor }: Props) => {
  const enabled = useMemo(() => items.filter((a) => a.enabled && a.text.trim()), [items]);

  if (enabled.length === 0) return null;

  const separator = `<span class="mx-6 text-primary/60">◆</span>`;
  const html = enabled
    .map((a) => markdownUser(a.text).replace(/<br\s*\/?>/g, " "))
    .join(separator);

  // Duration scales with content length so short bans don't fly by.
  const totalLen = enabled.reduce((n, a) => n + a.text.length, 0);
  const duration = Math.max(18, Math.min(90, Math.round(totalLen / 6)));

  const hasCustomBg = !!bgColor;
  const wrapperStyle: React.CSSProperties = hasCustomBg ? { backgroundColor: bgColor as string } : {};
  const textStyle: React.CSSProperties = textColor ? { color: textColor } : {};
  const labelStyle: React.CSSProperties = textColor
    ? { color: textColor, backgroundColor: "rgba(0,0,0,0.15)" }
    : {};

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
        <div className="flex-1 overflow-hidden">
          <div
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
