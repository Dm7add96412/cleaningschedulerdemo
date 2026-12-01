import { useEffect, type ReactNode } from 'react';
import styles from './SidePanel.module.css';

interface Props {
  title: string;
  onClose(): void;
  children: ReactNode;
}

/** The drawer on the right. It leaves the calendar visible and usable beside it. */
export function SidePanel({ title, onClose, children }: Props) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <aside role="dialog" aria-label={title} className={styles.panel}>
      <div className={styles.top}>
        <h2>{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </div>
      {children}
    </aside>
  );
}
