import { describe, expect, it } from 'vitest';
import { compareCandidates, type Candidate } from '../src/lib/ranking';

const candidate = (
  name: string,
  weekHours: number,
  workedHereBefore: boolean,
  travelWarning: string | null = null,
): Candidate => ({
  employeeId: 0,
  name,
  weekHours,
  workedHereBefore,
  travelWarning,
});

const rankedNames = (candidates: Candidate[]) => [...candidates].sort(compareCandidates).map((c) => c.name);

describe('compareCandidates', () => {
  it('ranks by fewest hours, then familiarity with the location, then name', () => {
    const candidates = [
      candidate('B', 10, false),
      candidate('A', 10, false),
      candidate('C', 10, true),
      candidate('D', 5, false),
    ];
    expect(rankedNames(candidates)).toEqual(['D', 'C', 'A', 'B']);
  });

  it('ranks anyone facing a tight bike trip after everyone else', () => {
    const candidates = [candidate('A', 0, true, 'Tight trip: X → Y, ~20 min by bike, 0 min between'), candidate('B', 10, false)];
    expect(rankedNames(candidates)).toEqual(['B', 'A']);
  });

  it('sorts names the Finnish way, with Ä after Z', () => {
    const candidates = [candidate('Äijälä', 10, false), candidate('Zetterberg', 10, false)];
    expect(rankedNames(candidates)).toEqual(['Zetterberg', 'Äijälä']);
  });
});
