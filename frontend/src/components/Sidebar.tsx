import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import type { UserDto } from '@shared/dto';
import { usePlannerPeriods, useSchedule } from '../api/hooks';
import { hasOpenShifts, rangeFor, type View } from '../lib/calendar';
import { useCalendarParams } from '../state/useCalendarParams';
import styles from './Sidebar.module.css';
import { UserMenu } from './UserMenu';
import { WarningSign } from './WarningSign';

const VIEWS: [View, string][] = [
  ['location', 'Location'],
  ['employee', 'Employee'],
];

/** The calendar's views at the top; who is logged in, with the way out in their menu, at the bottom. */
export function Sidebar({ me }: { me: UserDto }) {
  // The address bar holds the view, so this and the calendar cannot disagree.
  const params = useCalendarParams(me.role);
  // The same request as the calendar's, so it is made once and refreshes after every change.
  const { from, to } = rangeFor(params.range, params.date);
  const schedule = useSchedule(from, to);
  const warn = schedule.data !== undefined && hasOpenShifts(schedule.data.shifts, params.range, params.date);
  const isManager = me.role === 'manager';
  const planner = usePlannerPeriods(isManager);
  const planSoon = planner.data?.nextWeekEmpty != null;
  // The views belong to the calendar; from another page they lead back to it.
  const onCalendar = useLocation().pathname === '/';
  const navigate = useNavigate();
  const showView = (view: View) => (onCalendar ? params.set({ view }) : navigate(`/?view=${view}`));

  return (
    <aside aria-label="Sidebar" className={styles.sidebar}>
      <nav aria-labelledby="views-title" className={styles.views}>
        <h2 id="views-title">Shifts by</h2>
        {VIEWS.map(([view, label]) => (
          <button
            key={view}
            type="button"
            aria-pressed={onCalendar && params.view === view}
            aria-describedby={view === 'location' && warn ? 'open-shifts-warning' : undefined}
            onClick={() => showView(view)}
          >
            {label}
            {view === 'location' && warn && <WarningSign className={styles.warning} />}
          </button>
        ))}
        {/* Read out with the button, for those who cannot see the sign. */}
        {warn && (
          <span id="open-shifts-warning" hidden>
            There are open shifts
          </span>
        )}
      </nav>
      {isManager && (
        <nav aria-labelledby="actions-title" className={styles.views}>
          <h2 id="actions-title">Plan</h2>
          <NavLink to="/planner" aria-describedby={planSoon ? 'plan-soon-warning' : undefined}>
            Shift planner
            {planSoon && <WarningSign className={styles.warning} />}
          </NavLink>
          {planSoon && (
            <span id="plan-soon-warning" hidden>
              Next week has nobody planned
            </span>
          )}
        </nav>
      )}
      <div className={styles.account}>
        <UserMenu me={me} />
      </div>
    </aside>
  );
}
