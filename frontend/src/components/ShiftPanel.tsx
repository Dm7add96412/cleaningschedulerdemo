import type { EmployeeDto, LocationDto, ShiftDto, UserDto } from '@shared/dto';
import { ShiftDetails } from './ShiftDetails';
import { SidePanel } from './SidePanel';

interface Props {
  shift: ShiftDto;
  location: LocationDto;
  employees: EmployeeDto[];
  me: UserDto;
  /** Given when the panel was opened from a list to return to. */
  onBack?(): void;
  onClose(): void;
}

export function ShiftPanel({ onBack, onClose, ...details }: Props) {
  return (
    <SidePanel title={details.location.name} onClose={onClose}>
      {onBack && (
        <button type="button" className="link" onClick={onBack}>
          Back to list
        </button>
      )}
      {/* Keyed so that an error from one shift is not shown on the next. */}
      <ShiftDetails key={details.shift.id} {...details} />
    </SidePanel>
  );
}
