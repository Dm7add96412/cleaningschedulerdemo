import type { EmployeeDto } from '@shared/dto';
import { ChecklistFilter } from './ChecklistFilter';

interface Props {
  employees: EmployeeDto[];
  /** The chosen ids; none means everyone. */
  chosen: number[];
  onChange(chosen: number[]): void;
}

/** A button that opens a list of employees to tick: the calendar then shows only theirs. */
export function EmployeeFilter({ employees, chosen, onChange }: Props) {
  return (
    <ChecklistFilter
      label="Employees"
      allText="All employees"
      countText={(n) => `${n} employees`}
      clearText="Show everyone"
      choices={employees}
      chosen={chosen}
      onChange={onChange}
    />
  );
}
