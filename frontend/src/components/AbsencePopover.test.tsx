import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AbsenceDto, CreateAbsenceResult } from '@shared/dto';
import { makeShift } from '../test/fixtures';
import { mockFetch, renderWithProviders, sentBodies } from '../test/utils';
import { AbsencePopover } from './AbsencePopover';

const absence: AbsenceDto = {
  id: 9,
  employeeId: 3,
  type: 'sick',
  startDate: '2026-12-01',
  endDate: '2026-12-03',
  note: 'Flu',
};

function renderPopover(routes: Parameters<typeof mockFetch>[0] = {}) {
  const fake = mockFetch({ 'GET /api/absences/preview': { body: [] }, ...routes });
  const onClose = vi.fn();
  const onSaved = vi.fn();
  renderWithProviders(
    <AbsencePopover absence={absence} employeeName="Mikko Virtanen" onClose={onClose} onSaved={onSaved} />,
  );
  return { fake, onClose, onSaved };
}

const dialog = () => screen.getByRole('dialog', { name: 'Sick leave: Mikko Virtanen' });
const startField = () => screen.getByLabelText('Start date');
const endField = () => screen.getByLabelText('End date');

describe('AbsencePopover', () => {
  it('shows the dates to edit, the note, and Cancel, Save and Remove absence in that order', () => {
    renderPopover();
    expect(startField()).toHaveValue('2026-12-01');
    expect(endField()).toHaveValue('2026-12-03');
    expect(dialog()).toHaveTextContent('Flu');
    expect(within(dialog()).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Cancel',
      'Save',
      'Remove absence',
    ]);
    // Nothing to save until a date changes.
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('extends the absence, says what it will remove, and hands back what was freed', async () => {
    const freed = makeShift(20, 1, '2026-12-05');
    const result: CreateAbsenceResult = { absence: { ...absence, endDate: '2026-12-05' }, freedShifts: [freed] };
    const { fake, onSaved } = renderPopover({
      'GET /api/absences/preview': { body: [freed] },
      'PATCH /api/absences/9': { body: result },
    });

    await userEvent.clear(endField());
    await userEvent.type(endField(), '2026-12-05');

    expect(await within(dialog()).findByText('This will remove 1 shift')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
    expect(sentBodies(fake, 'PATCH', '/api/absences/9')).toEqual([{ startDate: '2026-12-01', endDate: '2026-12-05' }]);
  });

  it('will not save an end before the start', async () => {
    renderPopover();
    await userEvent.clear(startField());
    await userEvent.type(startField(), '2026-12-04');
    expect(dialog()).toHaveTextContent('The end date is before the start date.');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('closes on Cancel without changing anything', async () => {
    const { fake, onClose } = renderPopover();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(sentBodies(fake, 'PATCH', '/api/absences/9')).toEqual([]);
  });

  it('removes the absence', async () => {
    const { fake, onClose } = renderPopover({ 'DELETE /api/absences/9': { status: 204 } });
    expect(dialog()).toHaveTextContent('Shortening or removing it does not give back the removed shifts.');
    await userEvent.click(screen.getByRole('button', { name: 'Remove absence' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sentBodies(fake, 'DELETE', '/api/absences/9')).toHaveLength(1);
  });
});
