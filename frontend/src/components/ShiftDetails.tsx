import type { EmployeeDto, LocationDto, ShiftDto, SuggestionDto, TravelWarningDto, UserDto } from '@shared/dto';
import { useAssign, useSuggestions, useUnassign } from '../api/hooks';
import { dayHeader, formatHours, mapsUrl } from '../lib/calendar';
import { SwapSuggestions } from './SwapSuggestions';
import styles from './ShiftPanel.module.css';
import { Spinner } from './Spinner';

interface Props {
  shift: ShiftDto;
  location: LocationDto;
  employees: EmployeeDto[];
  me: UserDto;
  /** Manager only: tight bike trips; those touching this shift are shown. */
  travelWarnings?: TravelWarningDto[];
}

/** One shift: where and when, who is on it, and for the manager, who could be. */
export function ShiftDetails({ shift, location, employees, me, travelWarnings = [] }: Props) {
  const isManager = me.role === 'manager';
  const assign = useAssign();
  const unassign = useUnassign();
  const suggestions = useSuggestions(isManager ? shift.id : null);
  const isFull = shift.assignments.length >= shift.requiredStaff;
  const busy = assign.isPending || unassign.isPending;
  const error = assign.error ?? unassign.error ?? suggestions.error;

  const employee = (id: number) => employees.find((e) => e.id === id);
  /** Hours against the person's own limit, or alone when the employee list does not have them. */
  const weekHours = (person: SuggestionDto) => {
    const limit = employee(person.employeeId)?.maxWeeklyHours;
    const hours = formatHours(person.weekHours);
    return limit === undefined ? hours : `${hours} / ${formatHours(limit)}`;
  };

  const suggestionList = (title: string, list: SuggestionDto[]) => {
    if (list.length === 0) return null;
    const headingId = `shift-${shift.id}-${title.toLowerCase()}`;
    return (
      <>
        <h3 id={headingId}>{title}</h3>
        <ul aria-labelledby={headingId} className={styles.list}>
          {list.map((person) => (
            <li key={person.employeeId} className={person.available ? styles.item : styles.unavailable}>
              <div>
                <span className={styles.swatch} style={{ background: person.color }} />
                <strong>{person.name}</strong>
                {person.available ? (
                  <small>
                    {weekHours(person)} h this week
                    {person.workedHereBefore && ' · worked here before'}
                  </small>
                ) : (
                  person.reasons.map((reason) => <small key={reason}>{reason}</small>)
                )}
                {person.travelWarning && <small className={styles.travel}>{person.travelWarning}</small>}
              </div>
              <button
                type="button"
                className={person.available ? 'primary' : undefined}
                aria-label={`Assign ${person.name}`}
                disabled={!person.available || isFull || busy}
                onClick={() => {
                  unassign.reset();
                  assign.mutate({ shiftId: shift.id, employeeId: person.employeeId });
                }}
              >
                Assign
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  };

  return (
    <>
      <p className={styles.meta}>
        {location.address}{' '}
        <a href={mapsUrl(location.address)} target="_blank" rel="noreferrer">
          Map
        </a>
      </p>
      <p>
        <strong>
          {dayHeader(shift.date)} · {shift.startTime}–{shift.endTime}
        </strong>
        <br />
        {shift.assignments.length}/{shift.requiredStaff} staffed
      </p>

      {error && (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}

      <h3 id={`shift-${shift.id}-assigned`}>Assigned</h3>
      <ul aria-labelledby={`shift-${shift.id}-assigned`} className={styles.list}>
        {shift.assignments.map((assignment) => {
          const name = employee(assignment.employeeId)?.name;
          const trips = travelWarnings.filter(
            (w) => w.employeeId === assignment.employeeId && (w.fromShiftId === shift.id || w.toShiftId === shift.id),
          );
          return (
            <li key={assignment.id} className={styles.item}>
              <div>
                <span className={styles.swatch} style={{ background: employee(assignment.employeeId)?.color }} />
                <strong>{name}</strong>
                {trips.map((w) => (
                  <small key={`${w.fromShiftId}-${w.toShiftId}`} className={styles.travel}>
                    {w.message}
                  </small>
                ))}
                {isManager && trips.length > 0 && (
                  <SwapSuggestions employeeId={assignment.employeeId} shiftId={shift.id} />
                )}
              </div>
              {isManager && (
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  disabled={busy}
                  onClick={() => {
                    assign.reset();
                    unassign.mutate(assignment.id);
                  }}
                >
                  ×
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {shift.assignments.length === 0 && <p className={styles.meta}>Nobody yet.</p>}

      {isManager && (
        <>
          {isFull && <p className={styles.meta}>This shift is fully staffed. Remove someone to swap.</p>}
          {suggestions.isPending && <Spinner label="Finding people" size="small" />}
          {suggestionList('Available', suggestions.data?.filter((s) => s.available) ?? [])}
          {suggestionList('Unavailable', suggestions.data?.filter((s) => !s.available) ?? [])}
        </>
      )}
    </>
  );
}
