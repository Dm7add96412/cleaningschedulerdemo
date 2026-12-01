import type { AbsenceDto, EmployeeDto, LocationDto, ScheduleDto, ShiftDto, UserDto } from '@shared/dto';
import { dayHeader, monthGrid, shiftStatus, shortDate, type View } from '../lib/calendar';
import { AbsenceBand } from './AbsenceBand';
import { ShiftCard } from './ShiftCard';
import styles from './MonthGrid.module.css';

interface Props {
  view: View;
  date: string;
  /** Everything, or the id of one location or employee, depending on the view. */
  focus: 'all' | number;
  schedule: ScheduleDto;
  locations: LocationDto[];
  employees: EmployeeDto[];
  me: UserDto;
  onlyUnfilled: boolean;
  onShiftClick(shiftId: number): void;
  onDayClick(date: string): void;
  onAbsenceClick(absence: AbsenceDto): void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function MonthGrid(props: Props) {
  const { view, date, schedule, locations, employees, me } = props;
  const weeks = monthGrid(date);
  const month = date.slice(0, 7);
  const choices: { id: number }[] = view === 'location' ? locations : employees;
  // A stale or mistyped link may name an id that does not exist.
  const focus = choices.some((c) => c.id === props.focus) ? (props.focus as number) : 'all';

  const isOpen = (shift: ShiftDto) => shiftStatus(shift) !== 'filled';
  // The greyed days of neighbouring months do not count towards "this month".
  const nothingOpen = view === 'open' && !schedule.shifts.some((s) => s.date.startsWith(month) && isOpen(s));

  const absencesOn = (day: string) => schedule.absences.filter((a) => a.startDate <= day && day <= a.endDate);

  const unfilledDot = <span className={styles.dot} role="img" aria-label="Has unfilled shifts" />;

  function summary(day: string, shifts: ShiftDto[]) {
    const open = shifts.filter((s) => shiftStatus(s) !== 'filled').length;
    // Filtered: only the days that need attention, in either view.
    if (props.onlyUnfilled) {
      if (open === 0) return null;
      return (
        <p className={styles.summary}>
          {open} unfilled
          {unfilledDot}
        </p>
      );
    }
    if (view === 'location') {
      if (shifts.length === 0) return null;
      return (
        <p className={styles.summary}>
          {plural(shifts.length, 'shift')} · {open} unfilled
          {open > 0 && unfilledDot}
        </p>
      );
    }
    const working = new Set(shifts.flatMap((s) => s.assignments.map((a) => a.employeeId))).size;
    const absent = new Set(absencesOn(day).map((a) => a.employeeId)).size;
    if (working === 0 && absent === 0) return null;
    return (
      <p className={styles.summary}>
        {working} working · {absent} absent
      </p>
    );
  }

  const card = (shift: ShiftDto, withLocation: boolean) => (
    <ShiftCard
      key={shift.id}
      shift={shift}
      employees={employees}
      me={me}
      locationName={withLocation ? locations.find((l) => l.id === shift.locationId)?.name : undefined}
      onClick={props.onShiftClick}
    />
  );

  function cell(day: string, shifts: ShiftDto[]) {
    if (view === 'open') return shifts.filter(isOpen).map((shift) => card(shift, true));
    return focus === 'all' ? summary(day, shifts) : details(day, shifts, focus);
  }

  function details(day: string, shifts: ShiftDto[], id: number) {
    const chosen = shifts.filter(
      (s) =>
        (view === 'location' ? s.locationId === id : s.assignments.some((a) => a.employeeId === id)) &&
        (!props.onlyUnfilled || shiftStatus(s) !== 'filled'),
    );
    return (
      <>
        {view === 'employee' &&
          absencesOn(day)
            .filter((a) => a.employeeId === id)
            .map((absence) => (
              <AbsenceBand
                key={absence.id}
                absence={absence}
                onClick={me.role === 'manager' ? props.onAbsenceClick : undefined}
              />
            ))}
        {chosen.map((shift) => card(shift, view === 'employee'))}
      </>
    );
  }

  return (
    <div className={styles.scroll}>
      {nothingOpen && <p>No open shifts this month.</p>}
      <div className={styles.grid}>
        {weeks[0]!.map((day) => (
          <div key={day} className={styles.weekday}>
            {dayHeader(day).split(' ')[0]}
          </div>
        ))}
        {weeks.flat().map((day) => {
          const shifts = schedule.shifts.filter((s) => s.date === day);
          return (
            <div
              key={day}
              data-testid={`day-${day}`}
              className={day.startsWith(month) ? styles.day : `${styles.day} ${styles.outside}`}
            >
              <button
                type="button"
                className={styles.number}
                aria-label={`Show week of ${shortDate(day)}`}
                onClick={() => props.onDayClick(day)}
              >
                {Number(day.slice(8))}
              </button>
              {cell(day, shifts)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
