export interface Candidate {
  employeeId: number;
  name: string;
  weekHours: number;
  workedHereBefore: boolean;
}

/**
 * Orders available employees for a shift, best first: fewest hours that week
 * (spreads the work fairly), then familiarity with the location, then name.
 */
export function compareCandidates(a: Candidate, b: Candidate): number {
  return (
    a.weekHours - b.weekHours ||
    Number(b.workedHereBefore) - Number(a.workedHereBefore) ||
    a.name.localeCompare(b.name, 'fi')
  );
}
