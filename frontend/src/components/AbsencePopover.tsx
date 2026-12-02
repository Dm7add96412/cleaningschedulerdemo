import { useState } from 'react';
import type { AbsenceDto, AbsenceType, CreateAbsenceResult } from '@shared/dto';
import { useAbsencePreview, useDeleteAbsence, useUpdateAbsence } from '../api/hooks';
import { Modal } from './Modal';
import styles from './AbsenceDialog.module.css';

const TITLES: Record<AbsenceType, string> = { sick: 'Sick leave', holiday: 'Holiday', absent: 'Absent' };

interface Props {
  absence: AbsenceDto;
  employeeName: string;
  onClose(): void;
  /** After new dates are saved, with the shifts the added days freed. */
  onSaved(result: CreateAbsenceResult): void;
}

/** The manager's view of one absence, opened from its band in the calendar: change its dates or remove it. */
export function AbsencePopover({ absence, employeeName, onClose, onSaved }: Props) {
  const [startDate, setStartDate] = useState(absence.startDate);
  const [endDate, setEndDate] = useState(absence.endDate);
  const update = useUpdateAbsence();
  const remove = useDeleteAbsence();

  const endsTooEarly = startDate !== '' && endDate !== '' && endDate < startDate;
  const isValid = startDate !== '' && endDate !== '' && !endsTooEarly;
  const changed = startDate !== absence.startDate || endDate !== absence.endDate;

  // The person is already off the shifts inside the absence, so this finds only those in added days.
  const preview = useAbsencePreview(
    isValid && changed ? { employeeId: absence.employeeId, startDate, endDate } : null,
  );
  const count = preview.data?.length ?? 0;
  const error = update.error ?? remove.error ?? preview.error;
  const busy = update.isPending || remove.isPending;

  return (
    <Modal title={`${TITLES[absence.type]}: ${employeeName}`} onClose={onClose}>
      <div className={styles.form}>
        <label className={styles.field}>
          Start date
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label className={styles.field}>
          End date
          <input type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
        </label>
        {absence.note && <p>{absence.note}</p>}

        {endsTooEarly && <p className="error">The end date is before the start date.</p>}
        <p aria-live="polite">{isValid && changed && count > 0 && `This will remove ${count} shift${count === 1 ? '' : 's'}`}</p>
        <p>Shortening or removing it does not give back the removed shifts.</p>
        {error && (
          <p role="alert" className="error">
            {error.message}
          </p>
        )}

        <div className={styles.actions}>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            disabled={!isValid || !changed || busy}
            onClick={() => update.mutate({ id: absence.id, startDate, endDate }, { onSuccess: (result) => onSaved(result) })}
          >
            Save
          </button>
          <button type="button" disabled={busy} onClick={() => remove.mutate(absence.id, { onSuccess: onClose })}>
            Remove absence
          </button>
        </div>
      </div>
    </Modal>
  );
}
