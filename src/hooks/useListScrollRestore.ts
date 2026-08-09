import { useCallback, useRef } from "react";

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
  const savedIdRef = useRef<string | null>(null);
  const activeIdRef = useRef(activeId);
  const rafRef = useRef(0);
  activeIdRef.current = activeId;

  // Callback ref volontairement stable : il capture le scroll pendant le
  // démontage de la liste, avant que le DOM du ticket ne la remplace.
  return useCallback((node: T | null) => {
    if (!node) {
      const previous = bodyRef.current;
      if (previous && activeIdRef.current) {
        savedRef.current = previous.scrollTop;
        savedIdRef.current = activeIdRef.current;
      }
      bodyRef.current = null;
      cancelAnimationFrame(rafRef.current);
      return;
    }

    bodyRef.current = node;
    if (!savedIdRef.current || activeIdRef.current) return;

    let tries = 0;
    const restore = () => {
      const list = bodyRef.current;
      if (!list) return;

      const target = Array.from(list.querySelectorAll<HTMLElement>("[data-list-item-id]"))
        .find((item) => item.dataset.listItemId === savedIdRef.current);

      if (target) {
        const listRect = list.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const centeredTop = list.scrollTop + targetRect.top - listRect.top
          - Math.max(0, (list.clientHeight - targetRect.height) / 2);
        list.scrollTop = Math.max(0, Math.min(centeredTop, list.scrollHeight - list.clientHeight));
      } else {
        list.scrollTop = Math.min(savedRef.current, list.scrollHeight - list.clientHeight);
      }

      // Les données et hauteurs peuvent encore changer juste après le retour.
      if (++tries < 20) rafRef.current = requestAnimationFrame(restore);
    };
    rafRef.current = requestAnimationFrame(restore);
  }, []);
}

export default useListScrollRestore;
