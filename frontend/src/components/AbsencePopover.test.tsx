import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AbsenceDto } from '@shared/dto';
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

describe('AbsencePopover', () => {
  it('shows the details and removes the absence', async () => {
    const fake = mockFetch({ 'DELETE /api/absences/9': { status: 204 } });
    const onClose = vi.fn();
    renderWithProviders(<AbsencePopover absence={absence} employeeName="Mikko Virtanen" onClose={onClose} />);

    const dialog = screen.getByRole('dialog', { name: 'Sick leave: Mikko Virtanen' });
    expect(dialog).toHaveTextContent('1.12 – 3.12');
    expect(dialog).toHaveTextContent('Flu');
    expect(dialog).toHaveTextContent('Removing it does not give back the removed shifts.');
    await userEvent.click(screen.getByRole('button', { name: 'Remove absence' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sentBodies(fake, 'DELETE', '/api/absences/9')).toHaveLength(1);
  });
});
