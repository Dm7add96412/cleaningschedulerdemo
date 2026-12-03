import type { LocationDto } from '@shared/dto';
import { ChecklistFilter } from './ChecklistFilter';

interface Props {
  locations: LocationDto[];
  /** The chosen ids; none means every location. */
  chosen: number[];
  onChange(chosen: number[]): void;
}

/** A button that opens a list of locations to tick: the Location view then shows only those. */
export function LocationFilter({ locations, chosen, onChange }: Props) {
  return (
    <ChecklistFilter
      label="Locations"
      allText="All locations"
      countText={(n) => `${n} locations`}
      clearText="Show all locations"
      choices={locations}
      chosen={chosen}
      onChange={onChange}
    />
  );
}
