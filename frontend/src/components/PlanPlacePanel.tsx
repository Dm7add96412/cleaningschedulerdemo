import type { AutofillPlaceDto, EmployeeDto, LocationDto, ShiftDto } from '@shared/dto';
import { dayHeader, formatHours } from '../lib/calendar';
import { Modal } from './Modal';
import styles from './PlanPlacePanel.module.css';

/** "" means the place is left open. */
export type Choice = number | '';

interface Props {
  shift: ShiftDto;
  locations: LocationDto[];
  employees: EmployeeDto[];
  /** The shift's places in the plan, with their index among all the plan's places. */
  places: { index: number; place: AutofillPlaceDto }[];
  choiceAt(index: number): Choice;
  /** Each person's hours in the draft as it stands. */
  plannedHours(employeeId: number): number;
  onChoose(index: number, choice: Choice): void;
  onClose(): void;
}

/** Who takes each place of one shift in the draft: the proposal, someone else who could, or nobody. */
export function PlanPlacePanel({ shift, locations, employees, places, choiceAt, plannedHours, onChoose, onClose }: Props) {
  const location = locations.find((l) => l.id === shift.locationId)?.name ?? '';
  const nameOf = (id: number) => employees.find((e) => e.id === id)?.name ?? '';
  return (
    <Modal title={`${location} · ${dayHeader(shift.date)} ${shift.startTime}–${shift.endTime}`} onClose={onClose}>
      {places.map(({ index, place }, n) => {
        const choice = choiceAt(index);
        // Nobody twice on one shift: those chosen for its other places are not offered.
        const elsewhere = new Set(places.filter((p) => p.index !== index).map((p) => choiceAt(p.index)));
        const people = [place.proposed, ...place.alternatives].filter(
          (p): p is NonNullable<typeof p> => p !== null && !elsewhere.has(p.employeeId),
        );
        return (
          <div key={index} className={styles.place}>
            <label>
              {places.length > 1 ? `Person ${n + 1}` : 'Person'}
              <select
                value={String(choice)}
                onChange={(e) => onChoose(index, e.target.value === '' ? '' : Number(e.target.value))}
              >
                {people.map((p) => (
                  <option key={p.employeeId} value={p.employeeId}>
                    {p.name}
                  </option>
                ))}
                <option value="">Leave open</option>
              </select>
            </label>
            <small>
              {choice === ''
                ? people.length === 0
                  ? 'Nobody can take this place.'
                  : 'Nobody will be planned here.'
                : `${nameOf(choice)}: ${formatHours(plannedHours(choice))} h in this plan`}
            </small>
          </div>
        );
      })}
      <div className={styles.actions}>
        <button type="button" className="primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}
