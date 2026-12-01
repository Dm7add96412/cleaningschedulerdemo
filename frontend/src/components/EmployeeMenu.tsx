import { useEffect, useRef, useState } from 'react';
import styles from './WeekGrid.module.css';

/** The manager's menu behind an employee's name. */
export function EmployeeMenu({ name, onMarkAbsent }: { name: string; onMarkAbsent(): void }) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <div className={styles.menuContainer} ref={container}>
      <button
        type="button"
        className={styles.name}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {name}
      </button>
      {open && (
        <div role="menu" className={styles.menu}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onMarkAbsent();
            }}
          >
            Mark absent…
          </button>
        </div>
      )}
    </div>
  );
}
