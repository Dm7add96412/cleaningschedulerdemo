import type { EmployeeDto, LocationDto, ShiftDto, UserDto } from '@shared/dto';
import { ShiftDetails } from './ShiftDetails';
import { SidePanel } from './SidePanel';

interface Props {
  shift: ShiftDto;
  location: LocationDto;
  employees: EmployeeDto[];
  me: UserDto;
  onClose(): void;
}

export function ShiftPanel({ onClose, ...details }: Props) {
  return (
    <SidePanel title={details.location.name} onClose={onClose}>
      {/* Keyed so that an error from one shift is not shown on the next. */}
      <ShiftDetails key={details.shift.id} {...details} />
    </SidePanel>
  );
}
