import type { AbsenceDto, AbsenceType } from '@shared/dto';
import styles from './AbsenceBand.module.css';

export const ABSENCE_LABELS: Record<AbsenceType, string> = {
  sick: 'Sick',
  holiday: 'Holiday',
  absent: 'Absent',
};

interface Props {
  absence: AbsenceDto;
  /** Shown after the label, where the row does not say whose absence this is. */
  name?: string;
  /** As tall as the shift cards in the same row. */
  tall?: boolean;
  /** Week grid: one box over both of the person's rows for the day. */
  span?: boolean;
  /** Given only when the viewer may open the absence. */
  onClick?(absence: AbsenceDto): void;
}

export function AbsenceBand({ absence, name, tall, span, onClick }: Props) {
  const className = [styles.band, styles[absence.type], tall && styles.tall, span && styles.span].filter(Boolean).join(' ');
  const text = name ? `${ABSENCE_LABELS[absence.type]} · ${name}` : ABSENCE_LABELS[absence.type];
  return onClick ? (
    <button type="button" className={className} onClick={() => onClick(absence)}>
      {text}
    </button>
  ) : (
    <div className={className}>{text}</div>
  );
}
