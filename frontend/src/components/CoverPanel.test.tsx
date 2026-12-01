import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ShiftDto } from '@shared/dto';
import { employees, locations, makeShift, manager } from '../test/fixtures';
import { mockFetch, renderWithProviders } from '../test/utils';
import { CoverPanel } from './CoverPanel';

const first = makeShift(21, 1, '2026-12-01');
const second = makeShift(22, 2, '2026-12-02');

/** What the server returns now, which may differ from the shifts as they were freed. */
function renderCover(shifts: ShiftDto[], current: ShiftDto[] = shifts) {
  const fake = mockFetch({
    'GET /api/schedule': (url) => {
      const query = new URL(url, 'http://test').searchParams;
      const from = query.get('from')!;
      const to = query.get('to')!;
      return {
        body: { from, to, shifts: current.filter((s) => s.date >= from && s.date <= to), absences: [] },
      };
    },
    'GET /api/shifts/21/suggestions': { body: [] },
    'GET /api/shifts/22/suggestions': { body: [] },
  });
  const onClose = vi.fn();
  renderWithProviders(
    <CoverPanel shifts={shifts} locations={locations} employees={employees} me={manager} onClose={onClose} />,
  );
  return { fake, onClose };
}

const items = () => within(screen.getByRole('list', { name: 'Freed shifts' })).getAllByRole('listitem');

describe('CoverPanel', () => {
  it('lists the freed shifts with their count', () => {
    renderCover([first, second]);
    expect(screen.getByRole('dialog', { name: 'Shifts to cover (2)' })).toBeInTheDocument();
    expect(items()[0]).toHaveTextContent('City Hall');
    expect(items()[0]).toHaveTextContent('Tue 1.12 · 06:00–08:30');
    expect(items()[1]).toHaveTextContent('Valkea');
  });

  it('opens a shift and returns to the list', async () => {
    renderCover([first, second]);
    await userEvent.click(within(items()[1]!).getByRole('button'));

    const panel = screen.getByRole('dialog', { name: 'Valkea' });
    expect(panel).toHaveTextContent('Wed 2.12 · 06:00–08:30');
    await userEvent.click(screen.getByRole('button', { name: 'Back to list' }));
    expect(screen.getByRole('dialog', { name: 'Shifts to cover (2)' })).toBeInTheDocument();
  });

  it('ticks shifts that have since been filled', async () => {
    renderCover([first, second], [makeShift(21, 1, '2026-12-01', [2]), second]);
    expect(await within(items()[0]!).findByLabelText('Filled')).toBeInTheDocument();
    expect(items()[1]).toHaveTextContent('0/1');
    expect(within(items()[1]!).queryByLabelText('Filled')).not.toBeInTheDocument();
  });

  // The server accepts at most 42 days per request.
  it('keeps a long absence up to date with several requests', async () => {
    const far = makeShift(23, 1, '2027-02-15');
    const { fake } = renderCover([first, far], [first, makeShift(23, 1, '2027-02-15', [2])]);

    expect(await within(items()[1]!).findByLabelText('Filled')).toBeInTheDocument();
    expect(fake.mock.calls.map(([url]) => String(url))).toEqual([
      '/api/schedule?from=2026-12-01&to=2026-12-01',
      '/api/schedule?from=2027-02-15&to=2027-02-15',
    ]);
  });

  it('says so when no shifts need covering', () => {
    renderCover([]);
    expect(screen.getByText('No shifts need covering.')).toBeInTheDocument();
  });
});
