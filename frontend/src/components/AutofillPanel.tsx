import { useState } from 'react';
import type { AutofillConflictDto, AutofillPlaceDto, LocationDto, ShiftDto, SuggestionDto } from '@shared/dto';
import { useAutofillApply, useAutofillPreview } from '../api/hooks';
import { ApiError } from '../api/client';
import { dayHeader, formatHours, type AutofillScope } from '../lib/calendar';
import styles from './AutofillPanel.module.css';
import { Modal } from './Modal';
import { Spinner } from './Spinner';

interface Props {
  scope: AutofillScope;
  /** The week or month, for the panel's title. */
  title: string;
  /** The shifts on screen, to say when and where each place is. */
  shifts: ShiftDto[];
  locations: LocationDto[];
  onClose(): void;
}

/** "" means the place is left open. */
type Choice = number | '';

const people = (place: AutofillPlaceDto): SuggestionDto[] => (place.proposed ? [place.proposed, ...place.alternatives] : []);

/**
 * Proposes a person for every open place in the scope. Nothing is saved until the manager
 * confirms; each proposal can be changed or left open first.
 */
export function AutofillPanel({ scope, title, shifts, locations, onClose }: Props) {
  const preview = useAutofillPreview(scope);
  const apply = useAutofillApply();
  // Edits by row, over the proposals; a row is one place, and a shift can have several.
  const [edits, setEdits] = useState<Record<number, Choice>>({});

  const places = preview.data?.places ?? [];
  const choiceAt = (i: number): Choice => edits[i] ?? places[i]!.proposed?.employeeId ?? '';
  const chosen = places
    .map((place, i) => ({ shiftId: place.shiftId, employeeId: choiceAt(i) }))
    .filter((row): row is { shiftId: number; employeeId: number } => row.employeeId !== '');
  // Autofill's refusals are always rows.
  const conflicts = apply.error instanceof ApiError ? ((apply.error.details ?? []) as AutofillConflictDto[]) : [];

  const choose = (i: number, choice: Choice) => {
    apply.reset();
    setEdits({ ...edits, [i]: choice });
  };

  return (
    <Modal title={`Autofill · ${title}`} wide onClose={onClose}>
      {preview.isPending && <Spinner label="Finding people" />}
      {preview.error && (
        <p role="alert" className="error">
          {preview.error.message}
        </p>
      )}
      {preview.data && places.length === 0 && <p>No open places from today on.</p>}

      {places.length > 0 && (
        <>
          <p className={styles.meta}>Check the proposals, change any of them, then assign. Nothing is saved before.</p>
          <ul aria-label="Proposed places" className={styles.list}>
            {places.map((place, i) => {
              const shift = shifts.find((s) => s.id === place.shiftId);
              const location = locations.find((l) => l.id === shift?.locationId);
              const choice = choiceAt(i);
              const person = people(place).find((p) => p.employeeId === choice);
              const refused = conflicts.find((c) => c.shiftId === place.shiftId && c.employeeId === choice);
              return (
                <li key={i} className={styles.row}>
                  <div className={styles.when}>
                    {shift && `${dayHeader(shift.date)} · ${shift.startTime}–${shift.endTime} · `}
                    {location?.name}
                  </div>
                  {place.proposed ? (
                    <div className={styles.choice}>
                      <select
                        aria-label={`Person for ${location?.name} ${shift ? dayHeader(shift.date) : ''}`}
                        value={String(choice)}
                        onChange={(e) => choose(i, e.target.value === '' ? '' : Number(e.target.value))}
                      >
                        {people(place).map((p) => (
                          <option key={p.employeeId} value={p.employeeId}>
                            {p.name} · {formatHours(p.weekHours)} h{p.travelWarning && ' · ⚠ tight trip'}
                          </option>
                        ))}
                        <option value="">Leave open</option>
                      </select>
                      <button type="button" aria-label="Leave open" title="Leave open" onClick={() => choose(i, '')}>
                        ✕
                      </button>
                    </div>
                  ) : (
                    <p className={styles.meta}>No one available</p>
                  )}
                  {person?.travelWarning && <small className={styles.travel}>{person.travelWarning}</small>}
                  {refused?.reasons.map((reason) => (
                    <small key={reason} className={styles.refused}>
                      {reason}
                    </small>
                  ))}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {apply.error && (
        <p role="alert" className="error">
          {apply.error.message}
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={chosen.length === 0 || apply.isPending}
          onClick={() => apply.mutate(chosen, { onSuccess: onClose })}
        >
          Assign {chosen.length}
        </button>
      </div>
    </Modal>
  );
}
