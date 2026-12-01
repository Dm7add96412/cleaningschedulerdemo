import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { UserDto } from '@shared/dto';
import { useLogout } from '../api/hooks';
import styles from './AppShell.module.css';

export function AppShell({ me, children }: { me: UserDto; children: ReactNode }) {
  const logout = useLogout();
  const navigate = useNavigate();

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <strong>Cleaning Scheduler</strong>
        <span className={styles.user}>
          {me.name}
          {me.role === 'manager' && ' (manager)'}
        </span>
        <button type="button" onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login') })}>
          Log out
        </button>
      </header>
      <main className={styles.main}>{children}</main>
      <footer>Demo – fictional data</footer>
    </div>
  );
}
