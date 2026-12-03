import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RowOrdersDto } from '@shared/dto';
import { apiFetch } from '../api/client';

type RowView = keyof RowOrdersDto;

/**
 * The ids of the rows in the order the user dragged them into, kept on the server so it follows
 * them to any browser. Null is the default order. A change shows at once and is then saved.
 */
export function useRowOrder(view: RowView): [number[] | null, (order: number[] | null) => void] {
  const client = useQueryClient();
  const orders = useQuery({ queryKey: ['row-orders'], queryFn: () => apiFetch<RowOrdersDto>('/api/row-orders') });
  const save = useMutation({
    // One save at a time, in order, so a quick second drag cannot be overwritten by the first.
    scope: { id: 'row-orders' },
    mutationFn: (ids: number[] | null) =>
      ids
        ? apiFetch<void>(`/api/row-orders/${view}`, { method: 'PUT', body: JSON.stringify({ ids }) })
        : apiFetch<void>(`/api/row-orders/${view}`, { method: 'DELETE' }),
    onMutate: async (ids) => {
      await client.cancelQueries({ queryKey: ['row-orders'] });
      client.setQueryData<RowOrdersDto>(['row-orders'], (old) => ({ location: null, employee: null, ...old, [view]: ids }));
    },
    // A failed save shows the order the server kept.
    onError: () => client.invalidateQueries({ queryKey: ['row-orders'] }),
  });
  return [orders.data?.[view] ?? null, save.mutate];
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
