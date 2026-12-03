import { format } from 'date-fns';
import { useCallback, useRef, useState } from 'react';
import type { EmployeeDto, LocationDto } from '@shared/dto';
import { monthLabel, step, toDateString, weekDatesLabel, weekNumberLabel, type Range } from '../lib/calendar';
import { DatePicker } from './DatePicker';
import { EmployeeFilter } from './EmployeeFilter';
import { LocationFilter } from './LocationFilter';
import type { CalendarParams } from '../state/useCalendarParams';
import styles from './Toolbar.module.css';
import { WarningSign } from './WarningSign';

interface Props {
  params: CalendarParams;
  locations: LocationDto[];
  employees: EmployeeDto[];
  /** The "N unfilled" filter, for the manager in the Location view. */
  unfilled?: Filter;
  /** The "N absent" filter, for the manager in the Employee view. */
  absent?: Filter;
  /** Next to the unfilled filter: proposes people for the open places. */
  autofill?: { disabled: boolean; open(): void };
  /** By the arrows, in red: takes everyone off the shifts in view. */
  clear?: { disabled: boolean; open(): void };
  /** The employee and location filters, which narrow each other, and the button that clears every filter. */
  filters: Filters;
}

export interface Filters {
  /** Whom the employee filter offers. */
  employees: EmployeeDto[];
  /** Which locations the location filter offers. */
  locations: LocationDto[];
  people: number[];
  places: number[];
  setPeople(people: number[]): void;
  setPlaces(places: number[]): void;
  /** Whether any filter is on, the unfilled and absent ones included. */
  active: boolean;
  clear(): void;
}

interface Filter {
  count: number;
  active: boolean;
  toggle(): void;
}

const RANGES: [Range, string][] = [
  ['week', 'Week'],
  ['month', 'Month'],
];

function Segmented<T extends string>(props: {
  label: string;
  options: [T, string][];
  value: T;
  onChange(value: T): void;
}) {
  return (
    <div role="group" aria-label={props.label} className={styles.segmented}>
      {props.options.map(([value, text]) => (
        <button
          key={value}
          type="button"
          aria-pressed={props.value === value}
          onClick={() => props.onChange(value)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Toolbar({ params, locations, employees, unfilled, absent, autofill, clear, filters }: Props) {
  // With people chosen, the Employee month offers only them: anyone else's month would be empty.
  const chosen = employees.filter((e) => filters.people.includes(e.id));
  // Likewise, with locations chosen, the Location month offers only them.
  const chosenPlaces = locations.filter((l) => filters.places.includes(l.id));
  const choices =
    params.view === 'location'
      ? chosenPlaces.length > 0
        ? chosenPlaces
        : locations
      : chosen.length > 0
        ? chosen
        : employees;
  const focus = choices.some((c) => c.id === params.focus) ? params.focus : 'all';
  const unit = params.range === 'week' ? 'week' : 'month';
  const [picking, setPicking] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const closePicker = useCallback(() => setPicking(false), []);
  const isWeek = params.range === 'week';
  const label = isWeek ? `${weekNumberLabel(params.date)} · ${weekDatesLabel(params.date)}` : monthLabel(params.date);

  return (
    <div className={styles.toolbar}>
      <Segmented label="Range" options={RANGES} value={params.range} onChange={(range) => params.set({ range })} />

      {params.range === 'month' && (
        <select
          aria-label="Show"
          value={String(focus)}
          onChange={(e) => params.set({ focus: e.target.value === 'all' ? 'all' : Number(e.target.value) })}
        >
          <option value="all">{params.view === 'location' ? 'All locations' : 'All employees'}</option>
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.name}
            </option>
          ))}
        </select>
      )}

      <EmployeeFilter employees={filters.employees} chosen={filters.people} onChange={filters.setPeople} />

      {params.view === 'location' && (
        <LocationFilter locations={filters.locations} chosen={filters.places} onChange={filters.setPlaces} />
      )}

      <button
        type="button"
        disabled={!filters.active}
        title={filters.active ? 'Show everything again' : 'No filter is on'}
        onClick={filters.clear}
      >
        Clear all filters
      </button>

      {unfilled && (
        <button type="button" className={styles.chip} aria-pressed={unfilled.active} onClick={unfilled.toggle}>
          <WarningSign />
          {unfilled.count} unfilled
        </button>
      )}

      {autofill && (
        <button
          type="button"
          disabled={autofill.disabled}
          title={autofill.disabled ? 'No open places from today on' : 'Propose people for the open places'}
          onClick={autofill.open}
        >
          Autofill
        </button>
      )}


      {absent && (
        <button type="button" className={styles.chip} aria-pressed={absent.active} onClick={absent.toggle}>
          {absent.count} absent
        </button>
      )}

      <div className={styles.navigation}>
        {clear && (
          <button
            type="button"
            className={styles.danger}
            disabled={clear.disabled}
            title={clear.disabled ? 'Nobody on a shift from today on' : 'Take everyone off the shifts in view'}
            onClick={clear.open}
          >
            Clear all shifts
          </button>
        )}
        <button
          type="button"
          aria-label={`Previous ${unit}`}
          onClick={() => params.set({ date: step(params.range, params.date, -1) })}
        >
          ◀
        </button>
        <h1 aria-live="polite" aria-label={label} className={styles.range}>
          <button
            ref={opener}
            type="button"
            aria-label={label}
            aria-haspopup="dialog"
            aria-expanded={picking}
            title="Choose a date"
            className={styles.rangeButton}
            onClick={() => setPicking(!picking)}
          >
            {isWeek ? (
              <>
                <span>{weekNumberLabel(params.date)}</span>
                <span className={styles.dates}>{weekDatesLabel(params.date)}</span>
              </>
            ) : (
              <span>{label}</span>
            )}
          </button>
          {picking && (
            <DatePicker
              range={params.range}
              date={params.date}
              ignore={opener}
              onClose={closePicker}
              onPick={(date) => {
                setPicking(false);
                params.set({ date });
              }}
            />
          )}
        </h1>
        <button
          type="button"
          aria-label={`Next ${unit}`}
          onClick={() => params.set({ date: step(params.range, params.date, 1) })}
        >
          ▶
        </button>
        <button
          type="button"
          title={format(new Date(), 'd.M.yyyy')}
          onClick={() => params.set({ date: toDateString(new Date()) })}
        >
          Today
        </button>
      </div>
    </div>
  );
}
