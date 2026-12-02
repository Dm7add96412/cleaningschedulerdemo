import { addMonths, addYears, format, parseISO } from 'date-fns';
import { enGB } from 'date-fns/locale';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { monthGrid, monthLabel, toDateString, weekLabel, weekNumberLabel, type Range } from '../lib/calendar';
import styles from './DatePicker.module.css';

interface Props {
  range: Range;
  /** The date on screen. */
  date: string;
  /** A week's Monday, or a month's first day. */
  onPick(date: string): void;
  onClose(): void;
  /** Clicks here, such as on the button that opens the picker, do not close it. */
  ignore?: RefObject<HTMLElement | null>;
}

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/**
 * A small calendar under the date range: in the week range, a month of weeks to pick from; in the
 * month range, a year of months.
 */
export function DatePicker({ range, date, onPick, onClose, ignore }: Props) {
  const box = useRef<HTMLDivElement>(null);
  // The month (week range) or year (month range) the picker shows, as a date in it.
  const [shown, setShown] = useState(date);
  const today = toDateString(new Date());

  useEffect(() => {
    const closeOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!box.current?.contains(target) && !ignore?.current?.contains(target)) onClose();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [onClose, ignore]);

  const move = (direction: -1 | 1) =>
    setShown(toDateString((range === 'week' ? addMonths : addYears)(parseISO(shown), direction)));
  const unit = range === 'week' ? 'month' : 'year';

  return (
    <div ref={box} role="dialog" aria-label="Choose a date" className={styles.picker}>
      <div className={styles.header}>
        <button type="button" aria-label={`Previous ${unit}`} onClick={() => move(-1)}>
          ‹
        </button>
        <span>{range === 'week' ? monthLabel(shown) : shown.slice(0, 4)}</span>
        <button type="button" aria-label={`Next ${unit}`} onClick={() => move(1)}>
          ›
        </button>
      </div>

      {range === 'week' ? (
        <div className={styles.weeks}>
          <div className={styles.weekdays} aria-hidden="true">
            <span>Wk</span>
            {WEEKDAYS.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          {monthGrid(shown).map((days) => {
            const current = days.includes(date);
            return (
              <button
                key={days[0]}
                type="button"
                aria-label={weekLabel(days[0]!)}
                aria-current={current || undefined}
                className={styles.week}
                onClick={() => onPick(days[0]!)}
              >
                <span className={styles.number}>{weekNumberLabel(days[0]!).slice(5)}</span>
                {days.map((day) => (
                  <span
                    key={day}
                    className={[
                      styles.day,
                      day.slice(0, 7) !== shown.slice(0, 7) && styles.outside,
                      day === today && styles.today,
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    {Number(day.slice(8))}
                  </span>
                ))}
              </button>
            );
          })}
        </div>
      ) : (
        <div className={styles.months}>
          {Array.from({ length: 12 }, (_, i) => `${shown.slice(0, 4)}-${String(i + 1).padStart(2, '0')}-01`).map(
            (first) => (
              <button
                key={first}
                type="button"
                aria-label={monthLabel(first)}
                aria-current={first.slice(0, 7) === date.slice(0, 7) || undefined}
                className={[styles.month, first.slice(0, 7) === today.slice(0, 7) && styles.today].filter(Boolean).join(' ')}
                onClick={() => onPick(first)}
              >
                {format(parseISO(first), 'MMM', { locale: enGB })}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
