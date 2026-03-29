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

export function useDragReorder<T extends { id: string }>(
  items: T[],
  onReorder: (reordered: T[]) => void | Promise<void>
): DragHandlers<T> {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null!);
  const touchItem = useRef<number | null>(null);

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
    touchItem.current = index;
    setDragIndex(index);
  };

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (touchItem.current === null || !listRef.current) return;
      const touch = e.touches[0];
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
    if (touchItem.current !== null && overIndex !== null && touchItem.current !== overIndex) {
      reorder(touchItem.current, overIndex);
    }
    touchItem.current = null;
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
