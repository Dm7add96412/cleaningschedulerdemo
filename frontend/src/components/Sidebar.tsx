import { useNavigate } from 'react-router-dom';
import type { UserDto } from '@shared/dto';
import { useLogout, useSchedule } from '../api/hooks';
import { hasOpenShifts, rangeFor, type View } from '../lib/calendar';
import { useCalendarParams } from '../state/useCalendarParams';
import styles from './Sidebar.module.css';
import { WarningSign } from './WarningSign';

const VIEWS: [View, string][] = [
  ['location', 'Location'],
  ['employee', 'Employee'],
  ['open', 'Open shifts'],
];

/** The calendar's views at the top; who is logged in, and the way out, at the bottom. */
export function Sidebar({ me }: { me: UserDto }) {
  // The address bar holds the view, so this and the calendar cannot disagree.
  const params = useCalendarParams(me.role);
  // The same request as the calendar's, so it is made once and refreshes after every change.
  const { from, to } = rangeFor(params.range, params.date);
  const schedule = useSchedule(from, to);
  const warn = schedule.data !== undefined && hasOpenShifts(schedule.data.shifts, params.range, params.date);
  const logout = useLogout();
  const navigate = useNavigate();

  return (
    <aside aria-label="Sidebar" className={styles.sidebar}>
      <nav aria-labelledby="views-title" className={styles.views}>
        <h2 id="views-title">Views</h2>
        {VIEWS.map(([view, label]) => (
          <button
            key={view}
            type="button"
            aria-pressed={params.view === view}
            aria-describedby={view === 'open' && warn ? 'open-shifts-warning' : undefined}
            onClick={() => params.set({ view })}
          >
            {label}
            {view === 'open' && warn && <WarningSign className={styles.warning} />}
          </button>
        ))}
        {/* Read out with the button, for those who cannot see the sign. */}
        {warn && (
          <span id="open-shifts-warning" hidden>
            There are open shifts
          </span>
        )}
      </nav>
      <div className={styles.account}>
        <span>
          {me.name}
          {me.role === 'manager' && ' (manager)'}
        </span>
        <button type="button" onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login') })}>
          Log out
        </button>
      </div>
    </aside>
  );
}
