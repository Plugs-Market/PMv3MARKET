import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Megaphone } from "lucide-react";
import { markdownUser } from "@/lib/markdownUser";
import type { HomeAnnouncement } from "@/components/homePageBlocks";

interface Props {
  items: HomeAnnouncement[];
  bgColor?: string | null;
  textColor?: string | null;
}

/** Bouton « Infos » posé dans la vague de la bannière : déroule toutes les annonces. */
export default function AnnouncementsCollapse({ items, bgColor, textColor }: Props) {
  const list = items.filter((a) => a.enabled);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (list.length === 0) return null;

  const cardStyle = { ...(bgColor ? { background: bgColor } : {}), ...(textColor ? { color: textColor } : {}) };

  return (
    <div ref={ref} className="hs-ann" data-open={open}>
      <button
        type="button"
        className="hs-ann-btn"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        <Megaphone size={16} aria-hidden />
        <span className="hs-ann-title">Infos</span>
        <span className="hs-ann-badge" aria-label={`${list.length} annonces`}>{list.length}</span>
        <ChevronDown size={16} className="hs-ann-chev" aria-hidden />
      </button>
      <div id={id} className="hs-ann-panel" role="region" aria-label="Annonces">
        <div className="hs-ann-inner">
          {list.map((a, i) => (
            <div
              key={a.id}
              className={`hs-ann-card${i % 2 ? " hs-ann-card--alt" : ""}`}
              style={cardStyle}
              dangerouslySetInnerHTML={{ __html: markdownUser(a.text) }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
