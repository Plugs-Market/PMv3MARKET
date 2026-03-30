import { useState, useRef, useCallback, useEffect, type ReactNode } from "react";
import { LucideIcon } from "lucide-react";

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

  const [dragMode, setDragMode] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartPos = useRef<{ x: number; y: number } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // Sync when items change (new widgets added/removed)
  useEffect(() => {
    const itemIds = items.map((i) => i.id);
    setOrderedIds((prev) => {
      const filtered = prev.filter((id) => itemIds.includes(id));
      const newIds = itemIds.filter((id) => !filtered.includes(id));
      return [...filtered, ...newIds];
    });
  }, [items]);

  const orderedItems = orderedIds
    .map((id) => items.find((i) => i.id === id))
    .filter(Boolean) as WidgetItem[];

  const saveOrder = useCallback(
    (ids: string[]) => {
      setOrderedIds(ids);
      localStorage.setItem(storageKey, JSON.stringify(ids));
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

  // --- Long press detection ---
  const clearLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handlePointerDown = (index: number, clientX: number, clientY: number) => {
    touchStartPos.current = { x: clientX, y: clientY };
    clearLongPress();
    longPressTimer.current = setTimeout(() => {
      setDragMode(true);
      setDragIndex(index);
      // Haptic feedback if available
      if (navigator.vibrate) navigator.vibrate(30);
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (clientX: number, clientY: number) => {
    // Cancel long press if finger moved too much
    if (touchStartPos.current && !dragMode) {
      const dx = Math.abs(clientX - touchStartPos.current.x);
      const dy = Math.abs(clientY - touchStartPos.current.y);
      if (dx > 10 || dy > 10) clearLongPress();
    }

    if (!dragMode || dragIndex === null || !gridRef.current) return;
    const els = gridRef.current.querySelectorAll("[data-widget-idx]");
    for (let i = 0; i < els.length; i++) {
      const rect = els[i].getBoundingClientRect();
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        setOverIndex(i);
        break;
      }
    }
  };

  const handlePointerUp = () => {
    clearLongPress();
    if (dragMode && dragIndex !== null && overIndex !== null) {
      reorder(dragIndex, overIndex);
    }
    setDragMode(false);
    setDragIndex(null);
    setOverIndex(null);
    touchStartPos.current = null;
  };

  return (
    <div
      ref={gridRef}
      className="grid grid-cols-2 gap-3"
      onMouseLeave={handlePointerUp}
    >
      {orderedItems.map((item, idx) => {
        const Icon = item.icon;
        const isDragging = dragIndex === idx;
        const isOver = overIndex === idx && dragIndex !== idx;

        return (
          <button
            key={item.id}
            data-widget-idx={idx}
            onClick={() => {
              if (!dragMode) item.onClick();
            }}
            onMouseDown={(e) => handlePointerDown(idx, e.clientX, e.clientY)}
            onMouseMove={(e) => handlePointerMove(e.clientX, e.clientY)}
            onMouseUp={handlePointerUp}
            onTouchStart={(e) => {
              const t = e.touches[0];
              handlePointerDown(idx, t.clientX, t.clientY);
            }}
            onTouchMove={(e) => {
              e.preventDefault();
              const t = e.touches[0];
              handlePointerMove(t.clientX, t.clientY);
            }}
            onTouchEnd={handlePointerUp}
            className={`p-5 rounded-xl bg-card card-neon-border flex flex-col gap-3 text-left transition-all duration-200 select-none ${
              isDragging
                ? "opacity-50 scale-95 ring-2 ring-primary"
                : isOver
                ? "ring-2 ring-primary/50 scale-105"
                : "hover:neon-glow"
            } ${dragMode ? "cursor-grab" : ""}`}
          >
            <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center">
              <Icon size={20} className="text-primary" />
            </div>
            <span className="text-sm font-semibold text-foreground">{item.label}</span>
            <span className="text-xs text-muted-foreground">{item.description}</span>
          </button>
        );
      })}
    </div>
  );
};

export default DraggableWidgetGrid;
