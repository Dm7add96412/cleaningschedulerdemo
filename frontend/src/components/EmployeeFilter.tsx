import { useEffect, useRef, useState } from 'react';
import type { EmployeeDto } from '@shared/dto';
import styles from './EmployeeFilter.module.css';

interface Props {
  employees: EmployeeDto[];
  /** The chosen ids; none means everyone. */
  chosen: number[];
  onChange(chosen: number[]): void;
}

/** A button that opens a list of employees to tick: the calendar then shows only theirs. */
export function EmployeeFilter({ employees, chosen, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const known = chosen.filter((id) => employees.some((e) => e.id === id));
  const summary =
    known.length === 0
      ? 'All employees'
      : known.length === 1
        ? employees.find((e) => e.id === known[0])!.name
        : `${known.length} employees`;

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    return () => document.removeEventListener('mousedown', closeOutside);
  }, [open]);

  const toggle = (id: number) =>
    onChange(known.includes(id) ? known.filter((k) => k !== id) : employees.map((e) => e.id).filter((e) => e === id || known.includes(e)));

  return (
    <div
      ref={box}
      className={styles.filter}
      // Escape closes only this list, not a side panel that is open too, and goes back to the button.
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        opener.current?.focus();
      }}
    >
      <button
        type="button"
        aria-label={`Employees: ${summary}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        ref={opener}
        className={known.length > 0 ? `${styles.button} ${styles.active}` : styles.button}
        onClick={() => setOpen(!open)}
      >
        {summary} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Employees" className={styles.menu}>
          {employees.map((e) => (
            <label key={e.id} className={styles.option}>
              <input type="checkbox" checked={known.includes(e.id)} onChange={() => toggle(e.id)} />
              <span className={styles.swatch} style={{ background: e.color }} aria-hidden="true" />
              {e.name}
            </label>
          ))}
          <button type="button" className="link" disabled={known.length === 0} onClick={() => onChange([])}>
            Show everyone
          </button>
        </div>
      )}
    </div>
  );
}
