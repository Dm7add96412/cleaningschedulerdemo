import type { EmployeeDto } from '@shared/dto';
import { useClearShifts } from '../api/hooks';
import { Modal } from './Modal';
import styles from './ClearShiftsDialog.module.css';

interface Props {
  /** The shifts on screen that someone would be taken off. */
  shiftIds: number[];
  /** Only these people are taken off; everyone when empty. */
  people: EmployeeDto[];
  onClose(): void;
}

export function ClearShiftsDialog({ shiftIds, people, onClose }: Props) {
  const clear = useClearShifts();
  const count = shiftIds.length;
  const whom =
    people.length === 0
      ? null
      : people.length <= 3
        ? people.map((p) => p.name).join(', ')
        : `the ${people.length} chosen employees`;

  return (
    <Modal title="Clear all shifts" onClose={onClose}>
      <p className={styles.question}>Are you sure you want to clear all shifts?</p>
      <p>
        Clearing {count} {count === 1 ? 'shift' : 'shifts'}.
        {whom && <> Only {whom} will be taken off them.</>} Shifts that have already started are kept.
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
            clear.mutate(
              { shiftIds, ...(people.length > 0 && { employeeIds: people.map((p) => p.id) }) },
              { onSuccess: onClose },
            )
          }
        >
          Clear shifts
        </button>
      </div>
    </Modal>
  );
}
