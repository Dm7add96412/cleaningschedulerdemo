import { format, isValid, parseISO } from 'date-fns';
import { useSearchParams } from 'react-router-dom';
import type { Role } from '@shared/dto';
import type { Range, View } from '../lib/calendar';

export interface CalendarState {
  view: View;
  range: Range;
  date: string;
  /** In the month range: everything, or one location or employee id, depending on the view. */
  focus: 'all' | number;
  /** Only these employees' shifts, and in the Employee view only their rows; empty is everyone. */
  people: number[];
  /** The Employee view's week: rows by name, or by hours. */
  sort: Sort;
}

export type Sort = 'name' | 'most' | 'fewest';

export type CalendarParams = CalendarState & { set(changes: Partial<CalendarState>): void };

const oneOf = <T extends string>(value: string | null, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

const isDate = (value: string | null): value is string =>
  value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && isValid(parseISO(value));

/** What the calendar shows, kept in the address bar so that a reload or a shared link keeps it. */
export function useCalendarParams(role: Role): CalendarParams {
  const [search, setSearch] = useSearchParams();
  const date = search.get('date');
  const focus = Number(search.get('focus'));
  const state: CalendarState = {
    view: oneOf(search.get('view'), ['location', 'employee'], role === 'manager' ? 'location' : 'employee'),
    range: oneOf(search.get('range'), ['week', 'month'], 'week'),
    date: isDate(date) ? date : format(new Date(), 'yyyy-MM-dd'),
    focus: Number.isInteger(focus) && focus > 0 ? focus : 'all',
    people: [
      ...new Set(
        (search.get('people') ?? '')
          .split(',')
          .map(Number)
          .filter((id) => Number.isInteger(id) && id > 0),
      ),
    ],
    sort: oneOf(search.get('sort'), ['name', 'most', 'fewest'], 'name'),
  };

  return {
    ...state,
    set(changes) {
      const next = { ...state, ...changes };
      // A location id means nothing in the employee view, and the other way round.
      if (changes.view && changes.view !== state.view && changes.focus === undefined) next.focus = 'all';
      setSearch({
        view: next.view,
        range: next.range,
        date: next.date,
        focus: String(next.focus),
        // Left out at their defaults, to keep the address short.
        ...(next.people.length > 0 && { people: next.people.join(',') }),
        ...(next.sort !== 'name' && { sort: next.sort }),
      });
    },
  };
}
