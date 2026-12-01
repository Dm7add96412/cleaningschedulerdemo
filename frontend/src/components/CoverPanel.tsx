import { useCallback, useState } from 'react';
import type { EmployeeDto, LocationDto, ShiftDto, UserDto } from '@shared/dto';
import { useLiveShifts } from '../api/hooks';
import { dayHeader, shiftStatus } from '../lib/calendar';
import { ShiftPanel } from './ShiftPanel';
import { SidePanel } from './SidePanel';
import styles from './CoverPanel.module.css';

interface Props {
  /** The shifts an absence has just freed. */
  shifts: ShiftDto[];
  locations: LocationDto[];
  employees: EmployeeDto[];
  me: UserDto;
  onClose(): void;
}

/** After an absence: the freed shifts, each leading to its suggestions. */
export function CoverPanel({ shifts, locations, employees, me, onClose }: Props) {
  const current = useLiveShifts(shifts);
  const [openId, setOpenId] = useState<number | null>(null);
  const back = useCallback(() => setOpenId(null), []);

  const open = current.find((s) => s.id === openId);
  const openLocation = locations.find((l) => l.id === open?.locationId);
  if (open && openLocation) {
    return (
      <ShiftPanel
        shift={open}
        location={openLocation}
        employees={employees}
        me={me}
        onBack={back}
        onClose={onClose}
      />
    );
  }

  return (
    <SidePanel title={`Shifts to cover (${shifts.length})`} onClose={onClose}>
      {shifts.length === 0 ? (
        <p>No shifts need covering.</p>
      ) : (
        <ul aria-label="Freed shifts" className={styles.list}>
          {current.map((shift) => (
            <li key={shift.id}>
              <button type="button" onClick={() => setOpenId(shift.id)}>
                <span>
                  <strong>{locations.find((l) => l.id === shift.locationId)?.name}</strong>
                  <small>
                    {dayHeader(shift.date)} · {shift.startTime}–{shift.endTime}
                  </small>
                </span>
                {shiftStatus(shift) === 'filled' ? (
                  <span className={styles.done} role="img" aria-label="Filled">
                    ✓
                  </span>
                ) : (
                  <span className={styles.open}>
                    {shift.assignments.length}/{shift.requiredStaff}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </SidePanel>
  );
}
