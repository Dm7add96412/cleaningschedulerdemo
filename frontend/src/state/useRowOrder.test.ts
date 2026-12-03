import { describe, expect, it } from 'vitest';
import { inOrder, moved } from './useRowOrder';

const items = (...ids: number[]) => ids.map((id) => ({ id }));

describe('row order', () => {
  it('puts items in the stored order, with ones it does not name after, as they came', () => {
    expect(inOrder(items(1, 2, 3, 4), [3, 1]).map((i) => i.id)).toEqual([3, 1, 2, 4]);
    expect(inOrder(items(1, 2), null).map((i) => i.id)).toEqual([1, 2]);
  });

  it('moves an id before the one it lands on going up, and after it going down', () => {
    expect(moved([1, 2, 3, 4], 4, 2)).toEqual([1, 4, 2, 3]);
    expect(moved([1, 2, 3, 4], 1, 3)).toEqual([2, 3, 1, 4]);
    expect(moved([1, 2, 3], 2, 2)).toEqual([1, 2, 3]);
  });
});
