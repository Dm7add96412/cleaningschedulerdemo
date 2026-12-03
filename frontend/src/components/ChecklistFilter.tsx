import { useEffect, useRef, useState } from 'react';
import styles from './ChecklistFilter.module.css';

export interface Choice {
  id: number;
  name: string;
  /** Shown as a dot before the name, like a person's badge colour. */
  color?: string;
}

interface Props {
  /** What is chosen from, in the plural, such as "Employees". Names the button and its list. */
  label: string;
  /** The button's text with nothing chosen, such as "All employees". */
  allText: string;
  /** The button's text with several chosen, given their number. */
  countText(count: number): string;
  /** The list's last button, which clears the choice. */
  clearText: string;
  choices: Choice[];
  /** The chosen ids; none means all of them. */
  chosen: number[];
  onChange(chosen: number[]): void;
}

/** A button that opens a list to tick: the calendar then shows only what is ticked. */
export function ChecklistFilter({ label, allText, countText, clearText, choices, chosen, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const known = chosen.filter((id) => choices.some((c) => c.id === id));
  const summary =
    known.length === 0
      ? allText
      : known.length === 1
        ? choices.find((c) => c.id === known[0])!.name
        : countText(known.length);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    return () => document.removeEventListener('mousedown', closeOutside);
  }, [open]);

  const toggle = (id: number) =>
    onChange(known.includes(id) ? known.filter((k) => k !== id) : choices.map((c) => c.id).filter((c) => c === id || known.includes(c)));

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
        aria-label={`${label}: ${summary}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        ref={opener}
        className={known.length > 0 ? `${styles.button} ${styles.active}` : styles.button}
        onClick={() => setOpen(!open)}
      >
        {summary} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div role="dialog" aria-label={label} className={styles.menu}>
          {choices.map((c) => (
            <label key={c.id} className={styles.option}>
              <input type="checkbox" checked={known.includes(c.id)} onChange={() => toggle(c.id)} />
              {c.color && <span className={styles.swatch} style={{ background: c.color }} aria-hidden="true" />}
              {c.name}
            </label>
          ))}
          <button type="button" className="link" disabled={known.length === 0} onClick={() => onChange([])}>
            {clearText}
          </button>
        </div>
      )}
    </div>
  );
}
