import type { AbsenceDto, AbsenceType } from '@shared/dto';
import { useDeleteAbsence } from '../api/hooks';
import { shortDate } from '../lib/calendar';
import { Modal } from './Modal';
import styles from './AbsenceDialog.module.css';

const TITLES: Record<AbsenceType, string> = { sick: 'Sick leave', holiday: 'Holiday', absent: 'Absent' };

interface Props {
  absence: AbsenceDto;
  employeeName: string;
  onClose(): void;
}

/** The manager's view of one absence, opened from its band in the calendar. */
export function AbsencePopover({ absence, employeeName, onClose }: Props) {
  const remove = useDeleteAbsence();

  return (
    <Modal title={`${TITLES[absence.type]}: ${employeeName}`} onClose={onClose}>
      <p>
        <strong>
          {shortDate(absence.startDate)} – {shortDate(absence.endDate)}
        </strong>
      </p>
      {absence.note && <p>{absence.note}</p>}
      <p>Removing it does not give back the removed shifts.</p>
      {remove.error && (
        <p role="alert" className="error">
          {remove.error.message}
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>
          Close
        </button>
        <button
          type="button"
          className="primary"
          disabled={remove.isPending}
          onClick={() => remove.mutate(absence.id, { onSuccess: onClose })}
        >
          Remove absence
        </button>
      </div>
    </Modal>
  );
}
