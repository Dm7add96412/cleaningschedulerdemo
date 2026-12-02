import { useState } from 'react';
import type { SwapConflictDto, SwapDto, SwapShiftDto } from '@shared/dto';
import { ApiError } from '../api/client';
import { useSwap, useSwaps } from '../api/hooks';
import { dayHeader } from '../lib/calendar';
import { Spinner } from './Spinner';
import styles from './SwapSuggestions.module.css';

interface Props {
  employeeId: number;
  /** A shift of the person's tight trip. */
  shiftId: number;
}

const describe = (s: SwapShiftDto) => `${s.locationName} ${dayHeader(s.date)} ${s.startTime}–${s.endTime}`;

/**
 * Under a tight-trip note: one-click ways to remove the trip, handing a shift to someone free or
 * swapping with a colleague. The best one shows; the others wait behind a button.
 */
export function SwapSuggestions({ employeeId, shiftId }: Props) {
  const swaps = useSwaps(employeeId, shiftId);
  const swap = useSwap();
  const [showAll, setShowAll] = useState(false);

  // Finding fixes is a long search.
  if (swaps.isPending) {
    return (
      <div className={styles.box}>
        <Spinner label="Finding fixes" size="small" />
      </div>
    );
  }
  const all = swaps.data ?? [];
  // A refused swap refreshes the list, which often comes back empty: the reason must stay.
  if (all.length === 0 && !swap.error) return null;
  const shown = showAll ? all : all.slice(0, 1);
  const reasons =
    swap.error instanceof ApiError ? ((swap.error.details ?? []) as SwapConflictDto[]).flatMap((d) => d.reasons) : [];

  const make = (s: SwapDto) =>
    swap.mutate({
      employeeId: s.employeeId,
      giveShiftId: s.give.shiftId,
      otherEmployeeId: s.otherEmployeeId,
      ...(s.take && { takeShiftId: s.take.shiftId }),
    });

  return (
    <div className={styles.box}>
      {all.length > 0 && <p className={styles.intro}>Suggested fix:</p>}
      <ul className={styles.list}>
        {shown.map((s) => (
          <li key={`${s.give.shiftId}-${s.otherEmployeeId}-${s.take?.shiftId ?? "none"}`} className={styles.swap}>
            <div>
              {s.take && (
                <span>
                  {s.employeeName} takes {describe(s.take)} from {s.otherEmployeeName}
                </span>
              )}
              <span>
                {s.otherEmployeeName} takes {describe(s.give)} from {s.employeeName}
              </span>
            </div>
            <button type="button" className="primary" disabled={swap.isPending} onClick={() => make(s)}>
              {s.take ? 'Swap' : 'Hand over'}
            </button>
          </li>
        ))}
      </ul>
      {!showAll && all.length > 1 && (
        <button type="button" className="link" onClick={() => setShowAll(true)}>
          Show {all.length - 1} more fix{all.length === 2 ? '' : 'es'}
        </button>
      )}
      {swap.error && (
        <p role="alert" className="error">
          {swap.error.message}
          {reasons.map((r) => (
            <span key={r} className={styles.reason}>
              {r}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
