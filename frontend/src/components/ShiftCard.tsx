import type { EmployeeDto, ShiftDto, UserDto } from '@shared/dto';
import { shiftStatus } from '../lib/calendar';
import styles from './ShiftCard.module.css';

interface Props {
  shift: ShiftDto;
  employees: EmployeeDto[];
  me: UserDto;
  /** Shown above the names when the row does not already say where the shift is. */
  locationName?: string;
  onClick(shiftId: number): void;
}

export function ShiftCard({ shift, employees, me, locationName, onClick }: Props) {
  const status = shiftStatus(shift);
  const mine = shift.assignments.some((a) => a.employeeId === me.id);
  const classes = [styles.card, styles[status], mine && styles.mine].filter(Boolean).join(' ');

  return (
    <button type="button" className={classes} data-shift-id={shift.id} onClick={() => onClick(shift.id)}>
      <span className={styles.time}>
        {shift.startTime}–{shift.endTime}
      </span>
      {locationName && <span className={styles.location}>{locationName}</span>}
      <span className={styles.people}>
        {shift.assignments.map((assignment) => {
          const employee = employees.find((e) => e.id === assignment.employeeId);
          return (
            <span key={assignment.id} className={styles.chip} style={{ background: employee?.color }}>
              {employee?.name}
            </span>
          );
        })}
        {status === 'unfilled' && <span className={styles.note}>Unfilled</span>}
        {status === 'partial' && (
          <span className={styles.note}>
            {shift.assignments.length}/{shift.requiredStaff}
          </span>
        )}
      </span>
    </button>
  );
}
