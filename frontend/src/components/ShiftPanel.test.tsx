import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ShiftDto, SuggestionDto, UserDto } from '@shared/dto';
import { employees, locations, makeShift, manager, sanna } from '../test/fixtures';
import { mockFetch, renderWithProviders, stall, sentBodies } from '../test/utils';
import { ShiftPanel } from './ShiftPanel';

/** Needs two people and has one: Anna. */
const shift = makeShift(7, 1, '2026-12-02', [2], { requiredStaff: 2 });

const suggestion = (employeeId: number, name: string, extra: Partial<SuggestionDto> = {}): SuggestionDto => ({
  employeeId,
  name,
  color: '#000000',
  available: true,
  weekHours: 18,
  workedHereBefore: false,
  travelWarning: null,
  reasons: [],
  ...extra,
});

const suggestions = [
  suggestion(3, 'Mikko Virtanen', { workedHereBefore: true }),
  suggestion(5, 'Juho Nieminen', { weekHours: 22.5 }),
  suggestion(4, 'Sanna Heikkinen', {
    available: false,
    reasons: ['Sick leave 1.12–3.12', 'Busy: Valkea 06:00–09:00'],
  }),
];

const suggestionsRoute = { 'GET /api/shifts/7/suggestions': { body: suggestions } };

function renderPanel({ me = manager, shown = shift }: { me?: UserDto; shown?: ShiftDto } = {}) {
  const onClose = vi.fn();
  renderWithProviders(
    <ShiftPanel shift={shown} location={locations[0]!} employees={employees} me={me} onClose={onClose} />,
  );
  return { onClose };
}

const section = (name: string) => screen.findByRole('list', { name });

describe('ShiftPanel', () => {
  it('describes the shift and who is on it', () => {
    mockFetch(suggestionsRoute);
    renderPanel();
    const panel = screen.getByRole('dialog', { name: 'City Hall' });
    expect(panel).toHaveTextContent('Torikatu 10, 90100 Oulu');
    expect(panel).toHaveTextContent('Wed 2.12 · 06:00–08:30');
    expect(panel).toHaveTextContent('1/2 staffed');
    expect(within(screen.getByRole('list', { name: 'Assigned' })).getByText('Anna Korhonen')).toBeInTheDocument();
  });

  it('lists available people in the order given, with their hours', async () => {
    mockFetch(suggestionsRoute);
    renderPanel();
    const items = within(await section('Available')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Mikko Virtanen');
    expect(items[0]).toHaveTextContent('18 / 37.5 h this week · worked here before');
    // Juho is not in the employee list, so there is no limit to show.
    expect(items[1]).toHaveTextContent('22.5 h this week');
    expect(items[1]).not.toHaveTextContent('worked here before');
  });

  it("takes each person's weekly limit from the employee data, and assumes none it does not know", async () => {
    mockFetch({
      'GET /api/shifts/7/suggestions': {
        body: [suggestion(3, 'Mikko Virtanen'), suggestion(99, 'New Person', { weekHours: 4 })],
      },
    });
    const limited = employees.map((e) => (e.id === 3 ? { ...e, maxWeeklyHours: 30 } : e));
    renderWithProviders(
      <ShiftPanel shift={shift} location={locations[0]!} employees={limited} me={manager} onClose={vi.fn()} />,
    );
    const items = within(await section('Available')).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('18 / 30 h this week');
    expect(items[1]).toHaveTextContent('4 h this week');
    expect(items[1]).not.toHaveTextContent('/');
  });

  it('notes tight bike trips of assigned and available people', async () => {
    const message = 'Tight trip: Valkea → City Hall, ~9 min by bike, 0 min between';
    const fake = mockFetch({
      'GET /api/swaps': { body: [] },
      'GET /api/shifts/7/suggestions': {
        body: [suggestion(3, 'Mikko Virtanen', { travelWarning: 'Tight trip: Valkea → City Hall, ~9 min by bike, 5 min between' })],
      },
    });
    renderWithProviders(
      <ShiftPanel
        shift={shift}
        location={locations[0]!}
        employees={employees}
        me={manager}
        travelWarnings={[{ employeeId: 2, fromShiftId: 3, toShiftId: 7, neededMinutes: 9, gapMinutes: 0, message }]}
        onClose={vi.fn()}
      />,
    );
    expect(within(screen.getByRole('list', { name: 'Assigned' })).getByText(message)).toBeInTheDocument();
    const [mikko] = within(await section('Available')).getAllByRole('listitem');
    expect(mikko).toHaveTextContent('Tight trip: Valkea → City Hall, ~9 min by bike, 5 min between');
    // Swaps are looked for only for the assigned person with the tight trip.
    const asked = fake.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/swaps'));
    expect(asked).toEqual(['/api/swaps?employeeId=2&shiftId=7']);
  });

  it('shows every reason someone is unavailable, with Assign disabled', async () => {
    mockFetch(suggestionsRoute);
    renderPanel();
    const list = await section('Unavailable');
    expect(list).toHaveTextContent('Sick leave 1.12–3.12');
    expect(list).toHaveTextContent('Busy: Valkea 06:00–09:00');
    expect(within(list).getByRole('button', { name: 'Assign Sanna Heikkinen' })).toBeDisabled();
  });

  it('assigns the chosen person', async () => {
    const fake = mockFetch({ ...suggestionsRoute, 'POST /api/shifts/7/assignments': { status: 201 } });
    renderPanel();
    await userEvent.click(await screen.findByRole('button', { name: 'Assign Mikko Virtanen' }));
    await waitFor(() =>
      expect(sentBodies(fake, 'POST', '/api/shifts/7/assignments')).toEqual([{ employeeId: 3 }]),
    );
  });

  it('removes someone from the shift', async () => {
    const fake = mockFetch({ ...suggestionsRoute, 'DELETE /api/assignments/70': { status: 204 } });
    renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Remove Anna Korhonen' }));
    await waitFor(() => expect(sentBodies(fake, 'DELETE', '/api/assignments/70')).toHaveLength(1));
  });

  it("shows the server's message when an assignment is refused", async () => {
    mockFetch({
      ...suggestionsRoute,
      'POST /api/shifts/7/assignments': {
        status: 409,
        body: { error: { code: 'SHIFT_FULL', message: 'This shift is already fully staffed' } },
      },
    });
    renderPanel();
    await userEvent.click(await screen.findByRole('button', { name: 'Assign Mikko Virtanen' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This shift is already fully staffed');
  });

  it('disables every Assign button once the shift is full', async () => {
    mockFetch(suggestionsRoute);
    renderPanel({ shown: makeShift(7, 1, '2026-12-02', [2, 5], { requiredStaff: 2 }) });
    await section('Available');
    for (const button of screen.getAllByRole('button', { name: /^Assign/ })) expect(button).toBeDisabled();
    expect(screen.getByText(/fully staffed/)).toBeInTheDocument();
  });

  it('is read-only for an employee, and links to a map', () => {
    const fake = mockFetch({});
    renderPanel({ me: sanna });
    expect(screen.queryByRole('button', { name: /Assign|Remove/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Available' })).not.toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Map' });
    expect(link.getAttribute('href')).toContain('maps/search');
    expect(link).toHaveAttribute('target', '_blank');
    // Suggestions are for the manager only, so they are not even requested.
    expect(fake).not.toHaveBeenCalled();
  });

  it('closes from its button and with Escape', async () => {
    mockFetch(suggestionsRoute);
    const { onClose } = renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('shows a spinner while it ranks who could take the shift', async () => {
    const fake = mockFetch({});
    stall(fake, '/api/shifts/7/suggestions');
    renderPanel();
    expect(await screen.findByRole('status', { name: 'Finding people' })).toBeInTheDocument();
  });
});
