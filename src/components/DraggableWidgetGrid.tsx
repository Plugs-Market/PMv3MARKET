import { useState, useRef, useCallback, useEffect } from "react";
import { LucideIcon, GripVertical } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export interface WidgetItem {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  onClick: () => void;
}

interface DraggableWidgetGridProps {
  items: WidgetItem[];
  storageKey: string;
}

const LONG_PRESS_MS = 400;

const DraggableWidgetGrid = ({ items, storageKey }: DraggableWidgetGridProps) => {
  const [orderedIds, setOrderedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) return JSON.parse(saved);
    } catch {}
    return items.map((i) => i.id);
  });

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const touchCurrentItem = useRef<number | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchActivated = useRef(false);
  const touchStartPos = useRef<{ x: number; y: number } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // Charger l'ordre depuis la BDD via edge function admin uniquement si le localStorage est vide
  // (fallback cross-device). Le localStorage prend la priorite pour eviter le flash au refresh.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = localStorage.getItem("plugs_market_token");
      if (!token) return;

      // Si le localStorage contient deja un ordre valide, on garde celui-ci
      // pour eviter le saut visuel au refresh.
      try {
        const local = localStorage.getItem(storageKey);
        if (local) {
          const parsed = JSON.parse(local);
          const itemIds = items.map((i) => i.id);
          if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((id: string) => itemIds.includes(id))) {
            return; // Priorite au localStorage
          }
        }
      } catch {}

      const { data } = await supabase.functions.invoke("admin-widget-order", {
        body: { action: "get", session_token: token, key: storageKey },
      });
      const ordered = (data as any)?.ordered_ids as string[] | undefined;
      if (cancelled || !ordered?.length) return;
      const itemIds = items.map((i) => i.id);
      const filtered = ordered.filter((id) => itemIds.includes(id));
      const missing = itemIds.filter((id) => !filtered.includes(id));
      const merged = [...filtered, ...missing];
      setOrderedIds(merged);
      try {
        localStorage.setItem(storageKey, JSON.stringify(merged));
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Sync when items change (new widgets added/removed). We compare by content
  // to avoid creating a new array reference on every render — which would
  // trigger a re-render loop and visually "reset" the order.
  useEffect(() => {
    const itemIds = items.map((i) => i.id);
    setOrderedIds((prev) => {
      const filtered = prev.filter((id) => itemIds.includes(id));
      const newIds = itemIds.filter((id) => !filtered.includes(id));
      const merged = [...filtered, ...newIds];
      if (
        merged.length === prev.length &&
        merged.every((id, i) => id === prev[i])
      ) {
        return prev;
      }
      return merged;
    });
  }, [items]);

  const orderedItems = orderedIds
    .map((id) => items.find((i) => i.id === id))
    .filter(Boolean) as WidgetItem[];

  const saveOrder = useCallback(
    (ids: string[]) => {
      setOrderedIds(ids);
      try {
        localStorage.setItem(storageKey, JSON.stringify(ids));
      } catch {}
      // Persistance BDD via edge function admin
      const token = localStorage.getItem("plugs_market_token");
      if (token) {
        supabase.functions
          .invoke("admin-widget-order", {
            body: { session_token: token, key: storageKey, ordered_ids: ids },
          })
          .catch(() => {});
      }
    },
    [storageKey]
  );

  const reorder = useCallback(
    (from: number, to: number) => {
      if (from === to) return;
      const newOrder = [...orderedIds];
      const [moved] = newOrder.splice(from, 1);
      newOrder.splice(to, 0, moved);
      saveOrder(newOrder);
    },
    [orderedIds, saveOrder]
  );

  // --- Drag (mouse HTML5) ---
  const handleDragStart = (index: number) => setDragIndex(index);
  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    setOverIndex(index);
  };
  const handleDrop = (index: number) => {
    if (dragIndex !== null && dragIndex !== index) reorder(dragIndex, index);
    setDragIndex(null);
    setOverIndex(null);
  };
  const handleDragEnd = () => {
    setDragIndex(null);
    setOverIndex(null);
  };

  // --- Touch handlers (mobile) — long-press to start, cancels on scroll ---
  const clearLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleTouchStart = (e: React.TouchEvent, index: number) => {
    const touch = e.touches[0];
    touchActivated.current = false;
    touchStartPos.current = { x: touch.clientX, y: touch.clientY };
    clearLongPress();
    longPressTimer.current = setTimeout(() => {
      touchActivated.current = true;
      touchCurrentItem.current = index;
      setDragIndex(index);
      if (navigator.vibrate) navigator.vibrate(30);
    }, LONG_PRESS_MS);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touchActivated.current && touchStartPos.current) {
      const dx = Math.abs(touch.clientX - touchStartPos.current.x);
      const dy = Math.abs(touch.clientY - touchStartPos.current.y);
      if (dx > 10 || dy > 10) {
        clearLongPress();
        return;
      }
    }
    if (!touchActivated.current || touchCurrentItem.current === null || !gridRef.current) return;
    e.preventDefault();
    const els = gridRef.current.querySelectorAll("[data-widget-idx]");
    for (let i = 0; i < els.length; i++) {
      const rect = els[i].getBoundingClientRect();
      if (touch.clientY >= rect.top && touch.clientY <= rect.bottom) {
        setOverIndex(i);
        break;
      }
    }
  };

  const handleTouchEnd = () => {
    clearLongPress();
    if (
      touchActivated.current &&
      touchCurrentItem.current !== null &&
      overIndex !== null &&
      touchCurrentItem.current !== overIndex
    ) {
      reorder(touchCurrentItem.current, overIndex);
    }
    touchActivated.current = false;
    touchCurrentItem.current = null;
    touchStartPos.current = null;
    setDragIndex(null);
    setOverIndex(null);
  };

  return (
    <div ref={gridRef} className="flex flex-col gap-2">
      {orderedItems.map((item, idx) => {
        const Icon = item.icon;
        const isDragging = dragIndex === idx;
        const isOver = overIndex === idx && dragIndex !== idx;

        return (
          <div
            key={item.id}
            data-widget-idx={idx}
            onDragOver={(e) => handleDragOver(e, idx)}
            onDrop={() => handleDrop(idx)}
            onDragEnd={handleDragEnd}
            className={`flex items-center gap-3 px-4 py-3 rounded-xl bg-card card-neon-border transition-all duration-200 ${
              isDragging
                ? "opacity-50 scale-95"
                : isOver
                ? "ring-2 ring-primary"
                : ""
            }`}
          >
            <div
              draggable
              onDragStart={() => handleDragStart(idx)}
              onTouchStart={(e) => handleTouchStart(e, idx)}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              className="shrink-0 cursor-grab active:cursor-grabbing touch-none text-muted-foreground hover:text-foreground"
            >
              <GripVertical size={18} />
            </div>
            <button
              type="button"
              onClick={item.onClick}
              className="flex items-center gap-3 flex-1 min-w-0 text-left"
            >
              <div className="w-9 h-9 rounded-lg bg-primary/20 flex items-center justify-center shrink-0">
                <Icon size={18} className="text-primary" />
              </div>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="text-sm font-semibold text-foreground truncate">{item.label}</span>
                <span className="text-[11px] text-muted-foreground truncate">{item.description}</span>
              </div>
            </button>
          </div>
        );
      })}
    </div>
  );
};

export default DraggableWidgetGrid;