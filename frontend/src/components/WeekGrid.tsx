import type { ReactNode } from 'react';
import type { AbsenceDto, EmployeeDto, LocationDto, ScheduleDto, ShiftDto, UserDto } from '@shared/dto';
import { absentEmployeeIds, dayHeader, formatHours, shiftHours, shiftStatus, type View } from '../lib/calendar';
import { AbsenceBand } from './AbsenceBand';
import { ShiftCard } from './ShiftCard';
import styles from './WeekGrid.module.css';

interface Props {
  view: View;
  days: string[];
  schedule: ScheduleDto;
  locations: LocationDto[];
  employees: EmployeeDto[];
  me: UserDto;
  onlyUnfilled: boolean;
  /** Employee view: only the people absent during these days. */
  onlyAbsent: boolean;
  onShiftClick(shiftId: number): void;
  onAbsenceClick(absence: AbsenceDto): void;
  /** Given only for the manager, who can click a name to mark that employee absent. */
  onMarkAbsent?(employeeId: number): void;
}

interface Row {
  key: string;
  header: ReactNode;
  own?: boolean;
  cell(day: string): ReactNode;
}

export function WeekGrid(props: Props) {
  const { view, days, schedule, locations, employees, me, onlyUnfilled } = props;
  const visible = onlyUnfilled ? schedule.shifts.filter((s) => shiftStatus(s) !== 'filled') : schedule.shifts;
  const locationName = (id: number) => locations.find((l) => l.id === id)?.name;

  /** `rowEmployeeId` is given for cards in a person's row, which also name the location. */
  const cards = (shifts: ShiftDto[], rowEmployeeId?: number) =>
    shifts.map((shift) => (
      <ShiftCard
        key={shift.id}
        shift={shift}
        employees={employees}
        me={me}
        locationName={rowEmployeeId === undefined ? undefined : locationName(shift.locationId)}
        rowEmployeeId={rowEmployeeId}
        onClick={props.onShiftClick}
      />
    ));

  const locationRows = (): Row[] =>
    locations.map((location) => ({
      key: `location-${location.id}`,
      header: location.name,
      cell: (day) =>
        cards(visible.filter((s) => s.locationId === location.id && s.date === day)),
    }));

  const employeeRow = (employee: EmployeeDto): Row => {
    const isAssigned = (shift: ShiftDto) => shift.assignments.some((a) => a.employeeId === employee.id);
    // Counted from every shift, so that the filter does not change anyone's hours.
    const hours = schedule.shifts
      .filter((s) => days.includes(s.date) && isAssigned(s))
      .reduce((sum, s) => sum + shiftHours(s), 0);
    const { onMarkAbsent } = props;
    return {
      key: `employee-${employee.id}`,
      own: employee.id === me.id,
      header: (
        <>
          {onMarkAbsent ? (
            <button
              type="button"
              className={styles.name}
              title="Mark absent…"
              aria-haspopup="dialog"
              onClick={() => onMarkAbsent(employee.id)}
            >
              {employee.name}
            </button>
          ) : (
            <span>{employee.name}</span>
          )}
          <small>
            {formatHours(hours)} / {formatHours(employee.maxWeeklyHours)} h
          </small>
        </>
      ),
      cell: (day) => (
        <>
          {schedule.absences
            .filter((a) => a.employeeId === employee.id && a.startDate <= day && day <= a.endDate)
            .map((absence) => (
              <AbsenceBand
                key={absence.id}
                absence={absence}
                tall
                onClick={me.role === 'manager' ? props.onAbsenceClick : undefined}
              />
            ))}
          {cards(
            visible.filter((s) => s.date === day && isAssigned(s)),
            employee.id,
          )}
        </>
      ),
    };
  };

  const employeeRows = (): Row[] => {
    // A logged-in employee's own row comes first.
    const ordered = [...employees].sort((a, b) => Number(b.id === me.id) - Number(a.id === me.id));
    const absent = absentEmployeeIds(schedule.absences, 'week', days[0]!);
    return ordered.filter((e) => !props.onlyAbsent || absent.has(e.id)).map(employeeRow);
  };

  const rows = view === 'location' ? locationRows() : employeeRows();

  if (view === 'employee' && props.onlyAbsent && rows.length === 0) {
    return <p className={styles.empty}>No one is absent this week.</p>;
  }

  return (
    <div className={styles.scroll}>
      <div role="table" className={view === 'employee' ? `${styles.table} ${styles.people}` : styles.table}>
        <div role="row" className={styles.row}>
          <div role="columnheader" className={styles.corner}>
            <span className={styles.hidden}>{view === 'location' ? 'Location' : 'Employee'}</span>
          </div>
          {days.map((day) => (
            <div key={day} role="columnheader" className={styles.dayHeader}>
              {dayHeader(day)}
            </div>
          ))}
        </div>
        {rows.map((row) => (
          <div key={row.key} role="row" className={row.own ? `${styles.row} ${styles.own}` : styles.row}>
            <div role="rowheader" className={styles.rowHeader}>
              {row.header}
            </div>
            {days.map((day) => (
              <div key={day} role="cell" className={styles.cell}>
                {row.cell(day)}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
