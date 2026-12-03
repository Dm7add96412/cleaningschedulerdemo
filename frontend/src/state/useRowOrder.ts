import { useCallback, useState } from 'react';

/** The ids of the rows in the order the user dragged them into, kept in this browser. Null is the default order. */
export function useRowOrder(name: string): [number[] | null, (order: number[] | null) => void] {
  const key = `row-order:${name}`;
  const [order, setOrder] = useState<number[] | null>(() => read(key));
  // The view can change while the page stays: read the stored order again for the new key.
  const [shownKey, setShownKey] = useState(key);
  if (shownKey !== key) {
    setShownKey(key);
    setOrder(read(key));
  }
  const save = useCallback(
    (next: number[] | null) => {
      setOrder(next);
      try {
        if (next) localStorage.setItem(key, JSON.stringify(next));
        else localStorage.removeItem(key);
      } catch {
        // Storage may be full or turned off: the order then lasts until the page is left.
      }
    },
    [key],
  );
  return [order, save];
}

function read(key: string): number[] | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return Array.isArray(value) && value.every((v) => Number.isInteger(v)) ? (value as number[]) : null;
  } catch {
    return null;
  }
}

/** The items in the stored order; any the order does not name keep their place after those it does. */
export function inOrder<T extends { id: number }>(items: T[], order: number[] | null): T[] {
  if (!order) return items;
  const rank = new Map(order.map((id, i) => [id, i]));
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => (rank.get(a.item.id) ?? order.length + a.i) - (rank.get(b.item.id) ?? order.length + b.i))
    .map(({ item }) => item);
}

/** The ids with one moved to where another is: before it when moving up, after it when moving down. */
export function moved(ids: number[], from: number, to: number): number[] {
  const rest = ids.filter((id) => id !== from);
  const target = rest.indexOf(to);
  if (target < 0 || from === to) return ids;
  const down = ids.indexOf(from) < ids.indexOf(to);
  rest.splice(down ? target + 1 : target, 0, from);
  return rest;
}
