import { useEffect, useRef } from "react";

/**
 * Mémorise la position de défilement d'une liste quand on ouvre un élément,
 * puis la restaure quand on revient au listing.
 *
 * Usage :
 *   const listRef = useListScrollRestore(selectedTicket?.id ?? null);
 *   <div ref={listRef} className="admin-scroll-body">…</div>
 */
export function useListScrollRestore<T extends HTMLElement = HTMLDivElement>(
  activeId: string | null,
) {
  const bodyRef = useRef<T | null>(null);
  const savedRef = useRef(0);
  const prevActiveRef = useRef<string | null>(activeId);

  useEffect(() => {
    const prev = prevActiveRef.current;
    prevActiveRef.current = activeId;

    // Ouverture d'un élément : on mémorise la position courante
    if (!prev && activeId) {
      savedRef.current = bodyRef.current?.scrollTop ?? 0;
      return undefined;
    }

    // Retour au listing : on restaure la position
    if (prev && !activeId) {
      const target = savedRef.current;
      if (target <= 0) return undefined;
      let tries = 0;
      let raf = 0;
      const tick = () => {
        const el = bodyRef.current;
        if (el && el.scrollHeight > el.clientHeight) {
          el.scrollTop = Math.min(target, el.scrollHeight - el.clientHeight);
        }
        if (++tries < 30) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(raf);
    }

    return undefined;
  }, [activeId]);

  return bodyRef;
}

export default useListScrollRestore;
