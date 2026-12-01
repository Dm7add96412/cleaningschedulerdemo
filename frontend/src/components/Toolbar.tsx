import { format } from 'date-fns';
import type { EmployeeDto, LocationDto } from '@shared/dto';
import { step, toDateString, type Range } from '../lib/calendar';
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

/** Drawn here so that it takes the button's text colour and looks the same on every system. */
const WarningSign = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
    <path
      fillRule="evenodd"
      d="M10.3 3.2 1.5 18.4A2 2 0 0 0 3.2 21.4h17.6a2 2 0 0 0 1.7-3L13.700 3.200a2 2 0 0 0-3.400 0ZM10.800 9h2.400v6h-2.400Zm0 7.500h2.400v2.400h-2.400Z"
    />
  </svg>
);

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
      <Segmented label="Range" options={RANGES} value={params.range} onChange={(range) => params.set({ range })} />

      {params.range === 'month' && params.view !== 'open' && (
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
          <WarningSign />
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
