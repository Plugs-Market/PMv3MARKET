import { useState, useRef, useCallback, useEffect, useMemo } from "react";

export interface DragHandlers<T> {
  dragIndex: number | null;
  overIndex: number | null;
  listRef: React.RefObject<HTMLDivElement>;
  /** Items rendered in the current (optimistic) order. Always use this for rendering. */
  orderedItems: T[];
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
  // Optimistic ordering of ids: applied immediately on drop, cleared when the
  // upstream `items` prop catches up (e.g. after refetch) or on failure.
  const [optimisticIds, setOptimisticIds] = useState<string[] | null>(null);
  const listRef = useRef<HTMLDivElement>(null!);
  const touchItem = useRef<number | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchActivated = useRef(false);
  const startPos = useRef<{ x: number; y: number } | null>(null);

  // Compute the effective rendering order. If we have optimistic ids, apply them;
  // otherwise fall back to the prop. New items (added externally) are appended.
  const orderedItems = useMemo<T[]>(() => {
    if (!optimisticIds) return items;
    const map = new Map(items.map((it) => [it.id, it] as const));
    const result: T[] = [];
    for (const id of optimisticIds) {
      const it = map.get(id);
      if (it) {
        result.push(it);
        map.delete(id);
      }
    }
    for (const it of map.values()) result.push(it);
    return result;
  }, [items, optimisticIds]);

  // Clear the optimistic order when the upstream items match it (server confirmed)
  // or when the item set changed (add/remove) so we don't keep a stale override.
  useEffect(() => {
    if (!optimisticIds) return;
    const itemIds = items.map((i) => i.id);
    const sameSet =
      itemIds.length === optimisticIds.length &&
      itemIds.every((id) => optimisticIds.includes(id));
    if (!sameSet) {
      setOptimisticIds(null);
      return;
    }
    const sameOrder = itemIds.every((id, i) => id === optimisticIds[i]);
    if (sameOrder) setOptimisticIds(null);
  }, [items, optimisticIds]);

  const reorder = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) return;
      // Reorder based on the currently-displayed list so the move is consistent
      // with what the user sees (optimistic order).
      const baseline = optimisticIds
        ? (optimisticIds
            .map((id) => items.find((i) => i.id === id))
            .filter(Boolean) as T[])
        : items;
      const reordered = [...baseline];
      const [moved] = reordered.splice(fromIndex, 1);
      reordered.splice(toIndex, 0, moved);
      const newIds = reordered.map((i) => i.id);
      setOptimisticIds(newIds);
      try {
        await onReorder(reordered);
      } catch {
        // Roll back optimistic order on failure
        setOptimisticIds(null);
      }
    },
    [items, optimisticIds, onReorder]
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
    if (
      touchActivated.current &&
      touchItem.current !== null &&
      overIndex !== null &&
      touchItem.current !== overIndex
    ) {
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
    orderedItems,
    onDragStart,
    onDragOver,
    onDrop,
    onDragEnd,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
  };
}
