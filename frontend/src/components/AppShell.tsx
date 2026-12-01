import type { ReactNode } from 'react';
import type { UserDto } from '@shared/dto';
import { Sidebar } from './Sidebar';
import styles from './AppShell.module.css';

export function AppShell({ me, children }: { me: UserDto; children: ReactNode }) {
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <strong>Cleaning Scheduler</strong>
      </header>
      <div className={styles.body}>
        <Sidebar me={me} />
        <div className={styles.content}>
          <main className={styles.main}>{children}</main>
          <footer>Demo – fictional data</footer>
        </div>
      </div>
    </div>
  );
}
