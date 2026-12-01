import { useNavigate } from 'react-router-dom';
import type { UserDto } from '@shared/dto';
import { useLogout } from '../api/hooks';
import type { View } from '../lib/calendar';
import { useCalendarParams } from '../state/useCalendarParams';
import styles from './Sidebar.module.css';

const VIEWS: [View, string][] = [
  ['location', 'Location'],
  ['employee', 'Employee'],
  ['open', 'Open shifts'],
];

/** The calendar's views at the top; who is logged in, and the way out, at the bottom. */
export function Sidebar({ me }: { me: UserDto }) {
  // The address bar holds the view, so this and the calendar cannot disagree.
  const params = useCalendarParams(me.role);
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
            onClick={() => params.set({ view })}
          >
            {label}
          </button>
        ))}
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
