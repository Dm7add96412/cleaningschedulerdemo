import { describe, expect, it } from 'vitest';
import { todayInHelsinki } from '../src/lib/today';

describe('todayInHelsinki', () => {
  it('returns the Finnish date, even when it is still yesterday in UTC', () => {
    // 22:30 UTC is 00:30 the next day in Helsinki in winter.
    expect(todayInHelsinki(new Date('2026-12-01T22:30:00Z'))).toBe('2026-12-02');
    expect(todayInHelsinki(new Date('2026-12-01T21:30:00Z'))).toBe('2026-12-01');
  });

  it('follows summer time', () => {
    expect(todayInHelsinki(new Date('2026-06-01T21:30:00Z'))).toBe('2026-06-02');
  });
});
