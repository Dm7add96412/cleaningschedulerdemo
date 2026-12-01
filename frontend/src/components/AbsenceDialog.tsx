import { useState, type FormEvent } from 'react';
import type { CreateAbsenceResult, EmployeeDto } from '@shared/dto';
import { useAbsencePreview, useCreateAbsence, type NewAbsence } from '../api/hooks';
import { toDateString } from '../lib/calendar';
import { Modal } from './Modal';
import styles from './AbsenceDialog.module.css';

interface Props {
  employee: EmployeeDto;
  onClose(): void;
  onCreated(result: CreateAbsenceResult): void;
}

const TYPES: [NewAbsence['type'], string][] = [
  ['sick', 'Sick leave'],
  ['holiday', 'Holiday'],
];

export function AbsenceDialog({ employee, onClose, onCreated }: Props) {
  const [type, setType] = useState<NewAbsence['type']>('sick');
  const [startDate, setStartDate] = useState(() => toDateString(new Date()));
  // Null until edited: until then the end date follows the start date.
  const [chosenEnd, setChosenEnd] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const endDate = chosenEnd ?? startDate;

  const endsTooEarly = startDate !== '' && endDate !== '' && endDate < startDate;
  const isValid = startDate !== '' && endDate !== '' && !endsTooEarly;

  const preview = useAbsencePreview(isValid ? { employeeId: employee.id, startDate, endDate } : null);
  const create = useCreateAbsence();
  const count = preview.data?.length;
  const error = create.error ?? preview.error;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!isValid) return;
    create.mutate(
      { employeeId: employee.id, type, startDate, endDate, ...(note.trim() && { note: note.trim() }) },
      { onSuccess: (result) => onCreated(result) },
    );
  };

  return (
    <Modal title={`Mark ${employee.name} absent`} onClose={onClose}>
      <form className={styles.form} onSubmit={submit}>
        <fieldset>
          <legend>Type</legend>
          {TYPES.map(([value, label]) => (
            <label key={value}>
              <input type="radio" name="type" checked={type === value} onChange={() => setType(value)} />
              {label}
            </label>
          ))}
        </fieldset>
        <label className={styles.field}>
          Start date
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label className={styles.field}>
          End date
          <input type="date" value={endDate} min={startDate} onChange={(e) => setChosenEnd(e.target.value)} />
        </label>
        <label className={styles.field}>
          Note (optional)
          <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        {endsTooEarly && <p className="error">The end date is before the start date.</p>}
        <p aria-live="polite">
          {isValid && count !== undefined && `This will remove ${count} shift${count === 1 ? '' : 's'}`}
        </p>
        {error && (
          <p role="alert" className="error">
            {error.message}
          </p>
        )}

        <div className={styles.actions}>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!isValid || create.isPending}>
            Confirm
          </button>
        </div>
      </form>
    </Modal>
  );
}
