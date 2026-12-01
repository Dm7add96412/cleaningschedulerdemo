import { format } from 'date-fns';
import type { EmployeeDto, LocationDto } from '@shared/dto';
import { step, toDateString, type Range, type View } from '../lib/calendar';
import type { CalendarParams } from '../state/useCalendarParams';
import styles from './Toolbar.module.css';

interface Props {
  params: CalendarParams;
  label: string;
  locations: LocationDto[];
  employees: EmployeeDto[];
  /** The "N unfilled" filter, for the manager only. */
  unfilled?: { count: number; active: boolean; toggle(): void };
}

const VIEWS: [View, string][] = [
  ['location', 'Location'],
  ['employee', 'Employee'],
];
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

export function Toolbar({ params, label, locations, employees, unfilled }: Props) {
  const choices = params.view === 'location' ? locations : employees;
  const unit = params.range === 'week' ? 'week' : 'month';

  return (
    <div className={styles.toolbar}>
      <Segmented label="View" options={VIEWS} value={params.view} onChange={(view) => params.set({ view })} />
      <Segmented label="Range" options={RANGES} value={params.range} onChange={(range) => params.set({ range })} />

      {params.range === 'month' && (
        <select
          aria-label="Show"
          value={String(params.focus)}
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

      {unfilled && (
        <button type="button" className={styles.chip} aria-pressed={unfilled.active} onClick={unfilled.toggle}>
          {unfilled.count} unfilled
        </button>
      )}

      <div className={styles.navigation}>
        <button
          type="button"
          aria-label={`Previous ${unit}`}
          onClick={() => params.set({ date: step(params.range, params.date, -1) })}
        >
          ◀
        </button>
        <h1 aria-live="polite">{label}</h1>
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
