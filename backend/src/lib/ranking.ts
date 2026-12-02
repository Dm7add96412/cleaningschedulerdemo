export interface Candidate {
  employeeId: number;
  name: string;
  weekHours: number;
  workedHereBefore: boolean;
  /** Why taking the shift would mean a tight bike trip, or null. */
  travelWarning: string | null;
}

/**
 * Orders available employees for a shift, best first: no tight bike trip, then fewest hours that
 * week (spreads the work fairly), then familiarity with the location, then name.
 */
export function compareCandidates(a: Candidate, b: Candidate): number {
  return (
    Number(a.travelWarning !== null) - Number(b.travelWarning !== null) ||
    a.weekHours - b.weekHours ||
    Number(b.workedHereBefore) - Number(a.workedHereBefore) ||
    a.name.localeCompare(b.name, 'fi')
  );
}
