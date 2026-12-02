import type { AbsenceDto, EmployeeDto, LocationDto, ScheduleDto, ShiftDto, UserDto } from '@shared/dto';
import { absentEmployeeIds, dayHeader, monthGrid, shiftStatus, shortDate, travelMessagesFor, type View } from '../lib/calendar';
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
  /** Employee view: absences only, in place of summaries and shift cards. */
  onlyAbsent: boolean;
  onShiftClick(shiftId: number): void;
  onDayClick(date: string): void;
  onAbsenceClick(absence: AbsenceDto): void;
  /** The employee filter: "working" counts only these people; none or missing is everyone. */
  people?: number[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function MonthGrid(props: Props) {
  const { view, date, schedule, locations, employees, me } = props;
  const weeks = monthGrid(date);
  const month = date.slice(0, 7);
  const chosen = employees.filter((e) => props.people?.includes(e.id));
  // With people chosen, someone else's month would be empty: it shows everyone's instead.
  const choices: { id: number }[] = view === 'location' ? locations : chosen.length > 0 ? chosen : employees;
  // A stale or mistyped link may name an id that does not exist.
  const focus = choices.some((c) => c.id === props.focus) ? (props.focus as number) : 'all';

  const absencesOn = (day: string) => schedule.absences.filter((a) => a.startDate <= day && day <= a.endDate);
  const absenceOnly = view === 'employee' && props.onlyAbsent;
  const absentThisMonth = absentEmployeeIds(schedule.absences, 'month', date);
  const nobodyAbsent = absenceOnly && (focus === 'all' ? absentThisMonth.size === 0 : !absentThisMonth.has(focus));

  const band = (absence: AbsenceDto, { name, tall }: { name?: string; tall?: boolean } = {}) => (
    <AbsenceBand
      key={absence.id}
      absence={absence}
      name={name}
      tall={tall}
      onClick={me.role === 'manager' ? props.onAbsenceClick : undefined}
    />
  );

  function cell(day: string, shifts: ShiftDto[]) {
    if (focus !== 'all') return details(day, shifts, focus);
    if (!absenceOnly) return summary(day, shifts);
    return absencesOn(day).map((a) => band(a, { name: employees.find((e) => e.id === a.employeeId)?.name }));
  }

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
    const counted = props.people && props.people.length > 0 ? new Set(props.people) : null;
    const working = new Set(
      shifts.flatMap((s) => s.assignments.map((a) => a.employeeId)).filter((id) => !counted || counted.has(id)),
    ).size;
    const absent = new Set(absencesOn(day).map((a) => a.employeeId)).size;
    if (working === 0 && absent === 0) return null;
    return (
      <p className={styles.summary}>
        {working} working · {absent} absent
      </p>
    );
  }

  function details(day: string, shifts: ShiftDto[], id: number) {
    const chosen = shifts.filter(
      (s) =>
        !absenceOnly &&
        (view === 'location' ? s.locationId === id : s.assignments.some((a) => a.employeeId === id)) &&
        (!props.onlyUnfilled || shiftStatus(s) !== 'filled'),
    );
    return (
      <>
        {view === 'employee' &&
          absencesOn(day)
            .filter((a) => a.employeeId === id)
            .map((a) => band(a, { tall: true }))}
        {chosen.map((shift) => (
          <ShiftCard
            key={shift.id}
            shift={shift}
            employees={employees}
            me={me}
            locationName={
              view === 'employee' ? locations.find((l) => l.id === shift.locationId)?.name : undefined
            }
            rowEmployeeId={view === 'employee' ? id : undefined}
            travelWarnings={travelMessagesFor(
              schedule.travelWarnings,
              shift.id,
              employees,
              view === 'employee' ? id : undefined,
            )}
            onClick={props.onShiftClick}
          />
        ))}
      </>
    );
  }

  /** The whole box turns light red on days of the month with unfilled shifts (location summaries). */
  const dayClass = (day: string, shifts: ShiftDto[]) => {
    if (!day.startsWith(month)) return `${styles.day} ${styles.outside}`;
    const needsPeople =
      view === 'location' && focus === 'all' && shifts.some((s) => shiftStatus(s) !== 'filled');
    return needsPeople ? `${styles.day} ${styles.open}` : styles.day;
  };

  return (
    <div className={styles.scroll}>
      {nobodyAbsent && <p>No one is absent this month.</p>}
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
              className={dayClass(day, shifts)}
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
