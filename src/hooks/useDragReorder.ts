import { useState, useRef, useCallback } from "react";

export interface DragHandlers<T> {
  dragIndex: number | null;
  overIndex: number | null;
  listRef: React.RefObject<HTMLDivElement>;
  onDragStart: (index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (index: number) => void;
  onDragEnd: () => void;
  onTouchStart: (e: React.TouchEvent, index: number) => void;
  onTouchMove: (e: React.TouchEvent) => void;
  onTouchEnd: () => void;
}

const LONG_PRESS_DELAY = 500;

export function useDragReorder<T extends { id: string }>(
  items: T[],
  onReorder: (reordered: T[]) => void | Promise<void>
): DragHandlers<T> {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null!);
  const touchItem = useRef<number | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchActivated = useRef(false);
  const startPos = useRef<{ x: number; y: number } | null>(null);

  const reorder = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) return;
      const reordered = [...items];
      const [moved] = reordered.splice(fromIndex, 1);
      reordered.splice(toIndex, 0, moved);
      await onReorder(reordered);
    },
    [items, onReorder]
  );

  const clearLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const onDragStart = (index: number) => setDragIndex(index);

  const onDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    setOverIndex(index);
  };

  const onDrop = (index: number) => {
    if (dragIndex !== null && dragIndex !== index) reorder(dragIndex, index);
    setDragIndex(null);
    setOverIndex(null);
  };

  const onDragEnd = () => {
    setDragIndex(null);
    setOverIndex(null);
  };

  const onTouchStart = (e: React.TouchEvent, index: number) => {
    touchActivated.current = false;
    const touch = e.touches[0];
    startPos.current = { x: touch.clientX, y: touch.clientY };

    clearLongPress();
    longPressTimer.current = setTimeout(() => {
      touchActivated.current = true;
      touchItem.current = index;
      setDragIndex(index);
      if (navigator.vibrate) navigator.vibrate(30);
    }, LONG_PRESS_DELAY);
  };

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      const touch = e.touches[0];

      // Cancel long press if finger moved too far before activation
      if (!touchActivated.current && startPos.current) {
        const dx = Math.abs(touch.clientX - startPos.current.x);
        const dy = Math.abs(touch.clientY - startPos.current.y);
        if (dx > 10 || dy > 10) {
          clearLongPress();
          return;
        }
      }

      if (!touchActivated.current || touchItem.current === null || !listRef.current) return;

      e.preventDefault();
      const els = listRef.current.querySelectorAll("[data-drag-item]");
      for (let i = 0; i < els.length; i++) {
        const rect = els[i].getBoundingClientRect();
        if (touch.clientY >= rect.top && touch.clientY <= rect.bottom) {
          setOverIndex(i);
          break;
        }
      }
    },
    []
  );

  const onTouchEnd = () => {
    clearLongPress();
    if (touchActivated.current && touchItem.current !== null && overIndex !== null && touchItem.current !== overIndex) {
      reorder(touchItem.current, overIndex);
    }
    touchActivated.current = false;
    touchItem.current = null;
    startPos.current = null;
    setDragIndex(null);
    setOverIndex(null);
  };

  return {
    dragIndex,
    overIndex,
    listRef,
    onDragStart,
    onDragOver,
    onDrop,
    onDragEnd,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
  };
}
