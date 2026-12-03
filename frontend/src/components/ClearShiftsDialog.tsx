import type { AutofillScope } from '../lib/calendar';
import { useClearShifts } from '../api/hooks';
import { Modal } from './Modal';
import styles from './ClearShiftsDialog.module.css';

interface Props {
  scope: AutofillScope;
  /** Only these people are taken off; everyone when empty. */
  people: number[];
  count: number;
  onClose(): void;
}

export function ClearShiftsDialog({ scope, people, count, onClose }: Props) {
  const clear = useClearShifts();

  return (
    <Modal title="Clear all shifts" onClose={onClose}>
      <p className={styles.question}>Are you sure you want to clear all shifts?</p>
      <p>
        Clearing {count} {count === 1 ? 'shift' : 'shifts'}. Days that have passed are kept.
      </p>
      {clear.error && (
        <p role="alert" className="error">
          {clear.error.message}
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={styles.danger}
          disabled={clear.isPending}
          onClick={() =>
            clear.mutate({ ...scope, ...(people.length > 0 && { employeeIds: people }) }, { onSuccess: onClose })
          }
        >
          Clear shifts
        </button>
      </div>
    </Modal>
  );
}
