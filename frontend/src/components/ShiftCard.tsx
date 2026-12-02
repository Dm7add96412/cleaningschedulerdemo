import type { EmployeeDto, ShiftDto, UserDto } from '@shared/dto';
import { shiftStatus } from '../lib/calendar';
import styles from './ShiftCard.module.css';
import { WarningSign } from './WarningSign';

interface Props {
  shift: ShiftDto;
  employees: EmployeeDto[];
  me: UserDto;
  /** Shown above the names when the row does not already say where the shift is. */
  locationName?: string;
  /**
   * The employee whose row or calendar the card is in. Their name is left out, anyone else is
   * introduced with "With".
   */
  rowEmployeeId?: number;
  /** Manager only: why a shift on this card makes a tight bike trip, one line each. */
  travelWarnings?: string[];
  onClick(shiftId: number): void;
}

export function ShiftCard({ shift, employees, me, locationName, rowEmployeeId, travelWarnings = [], onClick }: Props) {
  const status = shiftStatus(shift);
  const mine = shift.assignments.some((a) => a.employeeId === me.id);
  const inRow = rowEmployeeId !== undefined;
  const classes = [styles.card, styles[status], mine && styles.mine, inRow && styles.inRow]
    .filter(Boolean)
    .join(' ');
  const named = shift.assignments.filter((a) => a.employeeId !== rowEmployeeId);
  // Squeezed cards show less, so the tooltip gives all of it.
  const tooltip = [
    `${shift.startTime}–${shift.endTime}`,
    locationName,
    named.length > 0 && `With ${named.map((a) => employees.find((e) => e.id === a.employeeId)?.name).join(', ')}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const title = [inRow && tooltip, ...travelWarnings].filter(Boolean).join('\n');

  return (
    <button type="button" className={classes} data-shift-id={shift.id}
      title={title || undefined}
      onClick={() => onClick(shift.id)}>
      <span className={styles.time}>
        {shift.startTime}–{shift.endTime}
        {travelWarnings.length > 0 && (
          <span role="img" aria-label="Tight trip" className={styles.travel}>
            <WarningSign />
          </span>
        )}
      </span>
      {locationName && (
        // The title gives the whole name if a long one is cut short.
        <span className={styles.location} title={locationName}>
          {locationName}
        </span>
      )}
      <span className={styles.people}>
        {inRow && named.length > 0 && <span className={styles.with}>With</span>}
        <span className={styles.names}>
          {named.map((assignment) => {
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
      </span>
    </button>
  );
}
