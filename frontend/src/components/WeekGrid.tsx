import { useState, type CSSProperties, type ReactNode } from 'react';
import type { AbsenceDto, EmployeeDto, LocationDto, ScheduleDto, ShiftDto, UserDto } from '@shared/dto';
import { absentEmployeeIds, dayHeader, formatHours, isMorningShift, shiftHours, shiftStatus, travelMessagesFor, type View } from '../lib/calendar';
import { inOrder, moved } from '../state/useRowOrder';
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
  /** A plan not yet saved: its shifts are drawn dashed. */
  draft?: boolean;
  /** Employee view: only these people's rows; none or missing is everyone. */
  people?: number[];
  /** Location view: only these locations' rows; none or missing is every location. */
  places?: number[];
  /** Employee view: rows by name (as given), or by hours in these days. */
  sort?: Sort;
  /** Employee view: given, the top left corner is a button that sorts by hours. */
  onSort?(sort: Sort): void;
  /** Location or person ids in the order the rows were dragged into; null or missing is the default. */
  order?: number[] | null;
  /** Given, the rows can be dragged by their headers into another order. */
  onReorder?(order: number[]): void;
  /** Given, the top left corner has a button that brings back the default order. */
  onReset?(): void;
}

type Sort = 'name' | 'most' | 'fewest';

/** Each click of the corner button: fewest hours first, then most first, then back to names. */
const NEXT_SORT: Record<Sort, Sort> = { name: 'fewest', fewest: 'most', most: 'name' };
const ARIA_SORT = { name: undefined, fewest: 'ascending', most: 'descending' } as const;
const SORT_ARROW: Record<Sort, string> = { name: '↕', fewest: '↑', most: '↓' };

interface Row {
  key: string;
  /** The location or person the row belongs to: a person's two rows move together. */
  id: number;
  header: ReactNode;
  own?: boolean;
  /** Employee view: each person has a morning row and an evening row. */
  part?: 'Morning' | 'Evening';
  /** Employee view: the person's badge colour, which the row is lightly tinted with. */
  tint?: string;
  cell(day: string): ReactNode;
}

export function WeekGrid(props: Props) {
  const { view, days, schedule, locations, employees, me, onlyUnfilled } = props;
  const visible = onlyUnfilled ? schedule.shifts.filter((s) => shiftStatus(s) !== 'filled') : schedule.shifts;
  const locationName = (id: number) => locations.find((l) => l.id === id)?.name;

  /** Each person's hours in these days, counted from every shift so that a filter changes no one's hours. */
  const hours = new Map<number, number>();
  if (view === 'employee') {
    for (const shift of schedule.shifts) {
      if (!days.includes(shift.date)) continue;
      for (const a of shift.assignments) hours.set(a.employeeId, (hours.get(a.employeeId) ?? 0) + shiftHours(shift));
    }
  }
  const hoursOf = (id: number) => hours.get(id) ?? 0;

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
        travelWarnings={travelMessagesFor(schedule.travelWarnings, shift.id, employees, rowEmployeeId)}
        onClick={props.onShiftClick}
      />
    ));

  const order = props.order ?? null;
  const orderedLocations = inOrder(locations, order);

  const locationRows = (): Row[] =>
    orderedLocations
      .filter((location) => !props.places || props.places.length === 0 || props.places.includes(location.id))
      .map((location) => ({
      key: `location-${location.id}`,
      id: location.id,
      header: location.name,
      cell: (day) =>
        cards(visible.filter((s) => s.locationId === location.id && s.date === day)),
    }));

  /** Each person gets a morning row and an evening row, so that empty halves of the day stand out. */
  const personRows = (employee: EmployeeDto): Row[] => {
    const isAssigned = (shift: ShiftDto) => shift.assignments.some((a) => a.employeeId === employee.id);
    const { onMarkAbsent } = props;
    const build = (part: 'Morning' | 'Evening'): Row => ({
      key: `employee-${employee.id}-${part}`,
      id: employee.id,
      own: employee.id === me.id,
      part,
      tint: employee.color,
      header:
        part === 'Morning' ? (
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
              {formatHours(hoursOf(employee.id))} / {formatHours(employee.maxWeeklyHours)} h
            </small>
          </>
        ) : (
          <span className={styles.hidden}>{employee.name}</span>
        ),
      cell: (day) => {
        // With nothing else that day, an absence is one box over both rows; it is drawn
        // from the morning row and the evening row stays empty.
        const free = !schedule.shifts.some((s) => s.date === day && isAssigned(s));
        return (
        <>
          {schedule.absences
            .filter((a) => a.employeeId === employee.id && a.startDate <= day && day <= a.endDate)
            .filter(() => !free || part === 'Morning')
            .map((absence) => (
              <AbsenceBand
                key={absence.id}
                absence={absence}
                tall
                span={free}
                onClick={me.role === 'manager' ? props.onAbsenceClick : undefined}
              />
            ))}
          {cards(
            visible.filter((s) => s.date === day && isAssigned(s) && isMorningShift(s) === (part === 'Morning')),
            employee.id,
          )}
        </>
        );
      },
    });
    return [build('Morning'), build('Evening')];
  };

  /**
   * Everyone, in the order their rows come: by hours if asked, else as dragged, else as given (by
   * name). Unless dragged elsewhere, a logged-in employee's own row comes first.
   */
  const orderedEmployees = (): EmployeeDto[] => {
    const byHours = props.sort === 'most' ? -1 : props.sort === 'fewest' ? 1 : 0;
    const ownFirst = (a: EmployeeDto, b: EmployeeDto) => (order ? 0 : Number(b.id === me.id) - Number(a.id === me.id));
    return [...inOrder(employees, byHours === 0 ? order : null)].sort(
      (a, b) => ownFirst(a, b) || byHours * (hoursOf(a.id) - hoursOf(b.id)),
    );
  };

  const employeeRows = (): Row[] => {
    const chosen = props.people && props.people.length > 0 ? new Set(props.people) : null;
    const ordered = orderedEmployees().filter((e) => !chosen || chosen.has(e.id));
    const absent = absentEmployeeIds(schedule.absences, 'week', days[0]!);
    return ordered.filter((e) => !props.onlyAbsent || absent.has(e.id)).flatMap(personRows);
  };

  const rows = view === 'location' ? locationRows() : employeeRows();
  const sort = props.sort ?? 'name';
  const sortable = view === 'employee' && props.onSort;
  const canReset = order !== null || sort !== 'name';

  // Dragging a row: whose it is, and the row it would land on.
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const { onReorder } = props;
  /** All ids in their current order, filtered-out ones included, so a drag keeps their places. */
  const allIds = () => (view === 'location' ? orderedLocations : orderedEmployees()).map((x) => x.id);
  const shownIds = [...new Set(rows.map((r) => r.id))];
  const endDrag = () => {
    setDragged(null);
    setOver(null);
  };
  /** One line where the dragged row would land: above the target's first row, or below its last. */
  const dropMark = (row: Row) => {
    if (dragged === null || over !== row.id || dragged === row.id) return undefined;
    const down = shownIds.indexOf(dragged) < shownIds.indexOf(row.id);
    if (down) return row.part === 'Morning' ? undefined : styles.dropAfter;
    return row.part === 'Evening' ? undefined : styles.dropBefore;
  };

  if (view === 'employee' && props.onlyAbsent && rows.length === 0) {
    return <p className={styles.empty}>No one is absent this week.</p>;
  }

  return (
    <div className={styles.scroll}>
      <div
        role="table"
        className={[styles.table, view === 'employee' && styles.people, props.draft && styles.draft].filter(Boolean).join(' ')}
      >
        <div role="row" className={styles.row}>
          <div role="columnheader" className={styles.corner} aria-sort={sortable ? ARIA_SORT[sort] : undefined}>
            <span className={styles.hidden}>{view === 'location' ? 'Location' : 'Employee'}</span>
            {sortable && (
              <button
                type="button"
                className={sort === 'name' ? styles.plain : `${styles.plain} ${styles.sorted}`}
                aria-label={`Sort by hours${sort === 'fewest' ? ', fewest first' : sort === 'most' ? ', most first' : ''}`}
                title={
                  sort === 'name'
                    ? 'Sort by hours, fewest first'
                    : sort === 'fewest'
                      ? 'Sort by hours, most first'
                      : 'Sort by name'
                }
                onClick={() => props.onSort!(NEXT_SORT[sort])}
              >
                Hours <span aria-hidden="true">{SORT_ARROW[sort]}</span>
              </button>
            )}
            {props.onReset && (
              <button
                type="button"
                className={styles.plain}
                disabled={!canReset}
                title={canReset ? 'Back to the default order' : 'The rows are in the default order'}
                onClick={props.onReset}
              >
                Reset
              </button>
            )}
          </div>
          {days.map((day) => (
            <div key={day} role="columnheader" className={styles.dayHeader}>
              {dayHeader(day)}
            </div>
          ))}
        </div>
        {rows.map((row) => (
          <div
            key={row.key}
            role="row"
            className={[
              styles.row,
              row.own && styles.own,
              row.part === 'Evening' && styles.second,
              row.tint && styles.tinted,
              dragged === row.id && styles.dragging,
              dropMark(row),
            ]
              .filter(Boolean)
              .join(' ')}
            style={row.tint ? ({ '--row-tint': row.tint } as CSSProperties) : undefined}
            onDragOver={
              onReorder && dragged !== null
                ? (e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (over !== row.id) setOver(row.id);
                  }
                : undefined
            }
            onDrop={
              onReorder && dragged !== null
                ? (e) => {
                    e.preventDefault();
                    if (dragged !== row.id) onReorder(moved(allIds(), dragged, row.id));
                    endDrag();
                  }
                : undefined
            }
          >
            <div
              role="rowheader"
              className={[styles.rowHeader, view === 'location' && styles.centered, onReorder && styles.handle]
                .filter(Boolean)
                .join(' ')}
              draggable={onReorder ? true : undefined}
              title={onReorder ? 'Drag to move the row' : undefined}
              onDragStart={
                onReorder
                  ? (e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(row.id));
                      setDragged(row.id);
                    }
                  : undefined
              }
              onDragEnd={onReorder ? endDrag : undefined}
            >
              {row.header}
              {row.part && <span className={styles.part}>{row.part}</span>}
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
