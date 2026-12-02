import { focusManager } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { SwapDto } from '@shared/dto';
import { mockFetch, renderWithProviders, stall, sentBodies } from '../test/utils';
import { SwapSuggestions } from './SwapSuggestions';

const at = (shiftId: number, locationName: string, startTime = '10:00', endTime = '13:00', date = '2026-12-03') => ({
  shiftId,
  date,
  startTime,
  endTime,
  locationName,
});

const swap = (otherEmployeeId: number, otherEmployeeName: string, take: SwapDto['take']): SwapDto => ({
  employeeId: 6,
  employeeName: 'Ville Järvinen',
  otherEmployeeId,
  otherEmployeeName,
  give: at(40, 'Oulu City Theatre'),
  take,
});

const swaps = [
  swap(7, 'Laura Mäkinen', at(41, 'Oulu City Library')),
  swap(2, 'Anna Korhonen', at(42, 'Oulu City Hall', '10:00', '12:30')),
  swap(8, 'Antti Koskinen', at(43, 'Tietomaa', '10:00', '13:00', '2026-12-04')),
];
const url = '/api/swaps?employeeId=6&shiftId=40';

const render = (routes: Parameters<typeof mockFetch>[0] = {}) => {
  const fake = mockFetch({ 'GET /api/swaps': { body: swaps }, ...routes });
  renderWithProviders(<SwapSuggestions employeeId={6} shiftId={40} />);
  return fake;
};

describe('SwapSuggestions', () => {
  it('describes the best swap in words, with the others behind a button', async () => {
    const fake = render();

    expect(await screen.findByText('Suggested fix:')).toBeInTheDocument();
    expect(fake.mock.calls.map(([u]) => String(u))).toContain(url);
    expect(screen.getByText('Ville Järvinen takes Oulu City Library Thu 3.12 10:00–13:00 from Laura Mäkinen')).toBeInTheDocument();
    expect(screen.getByText('Laura Mäkinen takes Oulu City Theatre Thu 3.12 10:00–13:00 from Ville Järvinen')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Swap' })).toHaveLength(1);
    expect(screen.queryByText(/from Anna Korhonen/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Show 2 more fixes' }));

    expect(screen.getByText('Ville Järvinen takes Oulu City Hall Thu 3.12 10:00–12:30 from Anna Korhonen')).toBeInTheDocument();
    expect(screen.getByText('Ville Järvinen takes Tietomaa Fri 4.12 10:00–13:00 from Antti Koskinen')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Swap' })).toHaveLength(3);
  });

  it('offers handing a shift over to someone free, in one line', async () => {
    const fake = render({ 'GET /api/swaps': { body: [swap(7, 'Laura Mäkinen', null)] }, 'POST /api/swaps': { status: 201, body: [] } });

    expect(await screen.findByText('Laura Mäkinen takes Oulu City Theatre Thu 3.12 10:00–13:00 from Ville Järvinen')).toBeInTheDocument();
    expect(screen.queryByText(/^Ville Järvinen takes/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hand over' }));

    await waitFor(() =>
      expect(sentBodies(fake, 'POST', '/api/swaps')).toEqual([{ employeeId: 6, giveShiftId: 40, otherEmployeeId: 7 }]),
    );
  });

  it('shows nothing when there is no swap to suggest', async () => {
    const fake = render({ 'GET /api/swaps': { body: [] } });
    await waitFor(() => expect(fake.mock.calls.map(([u]) => String(u))).toContain(url));
    expect(screen.queryByText(/Suggested fix/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('makes the swap', async () => {
    const fake = render({ 'POST /api/swaps': { status: 201, body: [] } });
    await userEvent.click(await screen.findByRole('button', { name: 'Swap' }));
    await waitFor(() =>
      expect(sentBodies(fake, 'POST', '/api/swaps')).toEqual([
        { employeeId: 6, giveShiftId: 40, otherEmployeeId: 7, takeShiftId: 41 },
      ]),
    );
  });

  it('says why a swap was refused', async () => {
    render({
      'POST /api/swaps': {
        status: 409,
        body: {
          error: {
            code: 'SWAP_CONFLICT',
            message: 'The swap could not be made',
            details: [{ reasons: ['Laura Mäkinen is no longer on that shift'] }],
          },
        },
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Swap' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The swap could not be made');
    expect(alert).toHaveTextContent('Laura Mäkinen is no longer on that shift');
  });

  it('keeps saying why a swap was refused when the swaps are gone afterwards', async () => {
    let asked = 0;
    render({
      // The refusal refreshes the list, which usually finds nothing left to suggest.
      'GET /api/swaps': () => ({ body: asked++ === 0 ? swaps : [] }),
      'POST /api/swaps': {
        status: 409,
        body: {
          error: {
            code: 'SWAP_CONFLICT',
            message: 'The swap could not be made',
            details: [{ reasons: ['Laura Mäkinen is no longer on that shift'] }],
          },
        },
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Swap' }));
    await waitFor(() => expect(asked).toBeGreaterThan(1));
    expect(await screen.findByRole('alert')).toHaveTextContent('Laura Mäkinen is no longer on that shift');
  });

  it('does not search again when the window regains focus', async () => {
    const fake = render();
    await screen.findByRole('button', { name: 'Swap' });
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.mock.calls.filter(([u]) => String(u) === url)).toHaveLength(1);
    focusManager.setFocused(undefined);
  });

  it('shows a spinner while it looks for fixes', async () => {
    const fake = mockFetch({});
    stall(fake, '/api/swaps');
    renderWithProviders(<SwapSuggestions employeeId={6} shiftId={40} />);
    expect(await screen.findByRole('status', { name: 'Finding fixes' })).toBeInTheDocument();
  });
});
