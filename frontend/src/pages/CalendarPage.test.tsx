import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../components/AppShell';
import { employees, locations, manager, sanna, schedule } from '../test/fixtures';
import { mockFetch, renderWithProviders, stall } from '../test/utils';
import { CalendarPage } from './CalendarPage';

const routes = {
  'GET /api/schedule': { body: schedule },
  'GET /api/locations': { body: locations },
  'GET /api/employees': { body: employees },
  'GET /api/row-orders': { body: { location: null, employee: null } },
  'GET /api/shifts/13/suggestions': { body: [] },
  'POST /api/autofill/preview': { body: { places: [] } },
  'GET /api/absences/preview': { body: [schedule.shifts[0]] },
  'POST /api/absences': {
    status: 201,
    body: { absence: schedule.absences[0], freedShifts: [schedule.shifts[2]] },
  },
};

const open = (url: string, me = manager, extra: Parameters<typeof mockFetch>[0] = {}) => {
  const fake = mockFetch({ ...routes, ...extra });
  renderWithProviders(
    <AppShell me={me}>
      <CalendarPage me={me} />
    </AppShell>,
    { url },
  );
  return fake;
};

describe('CalendarPage', () => {
  it('fetches and labels the week in the address bar, and moves to the next one', async () => {
    const fake = open('/?date=2026-12-01');
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Week 49 · 30 Nov – 6 Dec 2026' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));

    expect(screen.getByRole('heading', { name: 'Week 50 · 7 Dec – 13 Dec 2026' })).toBeInTheDocument();
    expect(fake.mock.calls.map(([url]) => String(url))).toContain('/api/schedule?from=2026-12-07&to=2026-12-13');
  });

  it('jumps to a week chosen from the calendar under the date range', async () => {
    open('/?date=2026-12-01');
    await screen.findByRole('table');
    const heading = screen.getByRole('heading', { name: 'Week 49 · 30 Nov – 6 Dec 2026' });
    // The week number on the first line, the dates on the second.
    expect(within(heading).getByText('Week 49')).toBeInTheDocument();
    expect(within(heading).getByText('30 Nov – 6 Dec 2026')).toBeInTheDocument();

    await userEvent.click(within(heading).getByRole('button'));
    const picker = screen.getByRole('dialog', { name: 'Choose a date' });
    await userEvent.click(within(picker).getByRole('button', { name: /^Week 51/ }));

    expect(screen.queryByRole('dialog', { name: 'Choose a date' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Week 51 · 14 Dec – 20 Dec 2026' })).toBeInTheDocument();
  });

  it('jumps to a month chosen from the calendar', async () => {
    open('/?date=2026-12-01&range=month');
    await userEvent.click(within(await screen.findByRole('heading', { name: 'December 2026' })).getByRole('button'));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Choose a date' })).getByRole('button', { name: 'February 2026' }));
    expect(screen.getByRole('heading', { name: 'February 2026' })).toBeInTheDocument();
  });

  it('switches to the month and back to a week by its day number', async () => {
    open('/?date=2026-12-15');
    await screen.findByRole('table');
    await userEvent.click(screen.getByRole('button', { name: 'Month' }));
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Show week of 1.12' }));
    expect(screen.getByRole('heading', { name: 'Week 49 · 30 Nov – 6 Dec 2026' })).toBeInTheDocument();
  });

  it('forgets the chosen location when switching to the employee view', async () => {
    open('/?date=2026-12-01&range=month&focus=2');
    await userEvent.click(await screen.findByRole('button', { name: 'Employee' }));
    expect(screen.getByRole('combobox', { name: 'Show' })).toHaveValue('all');
  });

  it('opens a shift, then replaces it with the cover list after an absence', async () => {
    open('/?date=2026-12-01');
    await userEvent.click(await screen.findByRole('button', { name: /Unfilled/ }));
    expect(screen.getByRole('dialog', { name: 'City Hall' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Employee' }));
    await userEvent.click(screen.getByRole('button', { name: 'Anna Korhonen' }));
    expect(screen.queryByRole('dialog', { name: 'City Hall' })).not.toBeInTheDocument();

    const dialog = screen.getByRole('dialog', { name: 'Mark Anna Korhonen absent' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByRole('dialog', { name: 'Shifts to cover (1)' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Mark Anna Korhonen absent' })).not.toBeInTheDocument();
  });

  it('closes the side panel on a click elsewhere, and switches shifts with one click', async () => {
    open('/?date=2026-12-01');
    await userEvent.click(await screen.findByRole('button', { name: /Unfilled/ }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'City Hall' })).getByText(/Torikatu/));
    expect(screen.getByRole('dialog', { name: 'City Hall' })).toBeInTheDocument();

    // Another shift: the panel changes straight to it.
    await userEvent.click(screen.getByRole('button', { name: /1\/2/ }));
    expect(screen.getByRole('dialog', { name: 'Valkea' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'City Hall' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('heading', { name: /^Week 49/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('counts unfilled shifts for the manager and filters on them', async () => {
    open('/?date=2026-12-01');
    const chip = await screen.findByRole('button', { name: '2 unfilled' });
    await userEvent.click(chip);
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Anna Korhonen')).not.toBeInTheDocument();
  });

  it('offers the unfilled button in the Location view only', async () => {
    open('/?date=2026-12-01');
    await userEvent.click(await screen.findByRole('button', { name: '2 unfilled' }));
    await userEvent.click(screen.getByRole('button', { name: 'Employee' }));
    expect(screen.queryByRole('button', { name: /unfilled$/ })).not.toBeInTheDocument();
    // The filter must not carry over to a view that cannot turn it off: Anna's filled shifts show.
    expect(screen.getAllByText('City Hall')).toHaveLength(2);
  });

  it('hides the unfilled button when every shift is filled', async () => {
    const filled = schedule.shifts.filter((s) => s.assignments.length >= s.requiredStaff);
    open('/?date=2026-12-01', manager, { 'GET /api/schedule': { body: { ...schedule, shifts: filled } } });
    expect(await screen.findByRole('button', { name: 'Autofill' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /unfilled$/ })).not.toBeInTheDocument();
  });

  it('puts a warning sign in the unfilled button, without changing how it is read out', async () => {
    open('/?date=2026-12-01');
    // The sign is decoration: the button is still called "2 unfilled".
    const chip = await screen.findByRole('button', { name: '2 unfilled' });
    const sign = chip.querySelector('svg');
    expect(sign).toBeInTheDocument();
    expect(sign).toHaveAttribute('aria-hidden', 'true');
  });

  it('hides the absent button when nobody is away', async () => {
    open('/?date=2026-12-01&view=employee', manager, { 'GET /api/schedule': { body: { ...schedule, absences: [] } } });
    expect(await screen.findAllByRole('rowheader')).not.toHaveLength(0);
    expect(screen.queryByRole('button', { name: /absent$/ })).not.toBeInTheDocument();
  });

  it('lets the manager show only absent people in the Employee view', async () => {
    open('/?date=2026-12-01&view=employee');
    const chip = await screen.findByRole('button', { name: '1 absent' });
    expect(chip).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(chip);

    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Mikko Virtanen' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Anna Korhonen' })).not.toBeInTheDocument();

    await userEvent.click(chip);
    expect(screen.getByRole('button', { name: 'Anna Korhonen' })).toBeInTheDocument();
  });

  it('keeps each filter to its own view', async () => {
    open('/?date=2026-12-01&view=employee');
    await userEvent.click(await screen.findByRole('button', { name: '1 absent' }));

    await userEvent.click(screen.getByRole('button', { name: 'Location' }));

    expect(screen.queryByRole('button', { name: /absent$/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2 unfilled' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByText('City Hall')).toHaveLength(1);
  });

  it('does not offer the absent filter to an employee', async () => {
    open('/?date=2026-12-01&view=employee', sanna);
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: /absent$/ })).not.toBeInTheDocument();
  });

  it('gives an employee a read-only calendar starting from the employee view', async () => {
    open('/?date=2026-12-01', sanna);
    await screen.findByRole('table');
    expect(screen.getByRole('button', { name: 'Employee' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /^\d+ unfilled$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Anna Korhonen' })).not.toBeInTheDocument();
  });
});

describe('CalendarPage, autofill', () => {
  afterEach(() => vi.useRealTimers());
  const setToday = (date: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${date}T12:00:00`));
  };

  it('offers Autofill to the manager in the location view, for the rest of the week', async () => {
    setToday('2026-12-01');
    const fake = open('/?date=2026-12-01');
    await userEvent.click(await screen.findByRole('button', { name: 'Autofill' }));
    expect(screen.getByRole('dialog', { name: 'Autofill · Week 49 · 30 Nov – 6 Dec 2026' })).toBeInTheDocument();
    const previews = fake.mock.calls.filter(([url]) => String(url) === '/api/autofill/preview');
    expect(JSON.parse(String(previews[0]![1]!.body))).toEqual({ from: '2026-12-01', to: '2026-12-06' });
  });

  it('disables Autofill when no open place is left in the week', async () => {
    setToday('2026-12-10');
    open('/?date=2026-12-01');
    expect(await screen.findByRole('button', { name: 'Autofill' })).toBeDisabled();
  });

  it('does not offer Autofill in the employee view', async () => {
    setToday('2026-12-01');
    open('/?date=2026-12-01&view=employee');
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: 'Autofill' })).not.toBeInTheDocument();
  });

  it('asks before clearing the shifts in view from today on, and clears them', async () => {
    setToday('2026-12-02');
    const fake = open('/?date=2026-12-01', manager, {
      'POST /api/assignments/clear': { body: { clearedShifts: 2 } },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Clear all shifts' }));

    // Shifts 14 and 15 have people; Tuesday's have passed.
    const dialog = screen.getByRole('dialog', { name: 'Clear all shifts' });
    expect(within(dialog).getByText('Are you sure you want to clear all shifts?')).toBeInTheDocument();
    expect(within(dialog).getByText(/Clearing 2 shifts\. Shifts that have already started are kept\./)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear shifts' }));

    const clears = fake.mock.calls.filter(([url]) => String(url) === '/api/assignments/clear');
    expect(JSON.parse(String(clears[0]![1]!.body))).toEqual({ shiftIds: [14, 15] });
    expect(screen.queryByRole('dialog', { name: 'Clear all shifts' })).not.toBeInTheDocument();
  });

  it('clears nothing when the manager cancels', async () => {
    setToday('2026-12-02');
    const fake = open('/?date=2026-12-01');
    await userEvent.click(await screen.findByRole('button', { name: 'Clear all shifts' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog', { name: 'Clear all shifts' })).not.toBeInTheDocument();
    expect(fake.mock.calls.some(([url]) => String(url) === '/api/assignments/clear')).toBe(false);
  });

  it('disables Clear all shifts when nobody is on a shift from today on', async () => {
    setToday('2026-12-10');
    open('/?date=2026-12-01');
    expect(await screen.findByRole('button', { name: 'Clear all shifts' })).toBeDisabled();
  });

  it("shows the rows in the user's order from the server, and Reset clears it there", async () => {
    const fake = open('/?date=2026-12-01', manager, {
      'GET /api/row-orders': { body: { location: [2, 1], employee: null } },
      'DELETE /api/row-orders/location': { status: 204 },
    });
    await screen.findByRole('table');
    await vi.waitFor(() =>
      expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Valkea', 'City Hall']),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));

    expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['City Hall', 'Valkea']);
    expect(fake.mock.calls.some(([url, init]) => String(url) === '/api/row-orders/location' && init?.method === 'DELETE')).toBe(true);
  });

  it('shows a spinner while the calendar loads', async () => {
    const fake = mockFetch(routes);
    stall(fake, '/api/schedule');
    renderWithProviders(
      <AppShell me={manager}>
        <CalendarPage me={manager} />
      </AppShell>,
      { url: '/?date=2026-12-01' },
    );
    expect(await screen.findByRole('status', { name: 'Loading the calendar' })).toBeInTheDocument();
  });

  describe('filtering by location', () => {
    const cardIds = () => [...document.querySelectorAll('[data-shift-id]')].map((c) => Number(c.getAttribute('data-shift-id')));

    it('shows only the chosen locations in the Location view, and keeps them in the address', async () => {
      open('/?date=2026-12-01');
      await screen.findByRole('table');
      await userEvent.click(screen.getByRole('button', { name: 'Locations: All locations' }));
      await userEvent.click(screen.getByRole('checkbox', { name: 'Valkea' }));

      expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Valkea']);
      expect(cardIds()).toEqual([12, 15]);
      expect(screen.getByRole('button', { name: 'Locations: Valkea' })).toBeInTheDocument();
    });

    it('autofills only the chosen locations', async () => {
      setToday('2026-12-01');
      const fake = open('/?date=2026-12-01&places=1');
      await userEvent.click(await screen.findByRole('button', { name: 'Autofill' }));
      const previews = fake.mock.calls.filter(([url]) => String(url) === '/api/autofill/preview');
      expect(JSON.parse(String(previews[0]![1]!.body))).toEqual({ from: '2026-12-01', to: '2026-12-06', locationIds: [1] });
    });

    const options = async (filter: RegExp) => {
      await userEvent.click(screen.getByRole('button', { name: filter }));
      const names = screen.getAllByRole('checkbox').map((c) => c.closest('label')!.textContent);
      await userEvent.keyboard('{Escape}');
      return names;
    };

    it('offers only the people at the chosen locations, and only the locations of the chosen people', async () => {
      // City Hall has Anna; Valkea has Mikko and Sanna.
      open('/?date=2026-12-01&places=2');
      await screen.findByRole('table');
      expect(await options(/^Employees/)).toEqual(['Mikko Virtanen', 'Sanna Heikkinen']);

      await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
      await userEvent.click(screen.getByRole('button', { name: /^Employees/ }));
      await userEvent.click(screen.getByRole('checkbox', { name: 'Anna Korhonen' }));
      await userEvent.keyboard('{Escape}');
      expect(await options(/^Locations/)).toEqual(['City Hall']);
    });

    const choose = async (filter: RegExp, name: string) => {
      await userEvent.click(screen.getByRole('button', { name: filter }));
      await userEvent.click(screen.getByRole('checkbox', { name }));
      await userEvent.keyboard('{Escape}');
    };

    it('keeps the locations chosen first while people are ticked on and off', async () => {
      open('/?date=2026-12-01');
      await screen.findByRole('table');
      await choose(/^Locations/, 'City Hall');
      await choose(/^Locations/, 'Valkea');

      await choose(/^Employees/, 'Anna Korhonen');
      expect(screen.getByRole('button', { name: 'Locations: 2 locations' })).toBeInTheDocument();
      // Locations lead: their list still offers every location.
      expect(await options(/^Locations/)).toEqual(['City Hall', 'Valkea']);

      await choose(/^Employees/, 'Anna Korhonen');
      expect(screen.getByRole('button', { name: 'Employees: All employees' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Locations: 2 locations' })).toBeInTheDocument();
      expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['City Hall', 'Valkea']);
    });

    it('keeps the people chosen first while locations are ticked on and off', async () => {
      // Anna works at City Hall, Mikko at Valkea.
      open('/?date=2026-12-01&people=2,3');
      await screen.findByRole('table');
      await choose(/^Locations/, 'Valkea');

      expect(screen.getByRole('button', { name: 'Employees: 2 employees' })).toBeInTheDocument();
      expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Valkea']);
      expect(await options(/^Employees/)).toEqual(['Anna Korhonen', 'Mikko Virtanen', 'Sanna Heikkinen']);
    });

    it('keeps a chosen person whom the leading locations no longer fit, ticked in the list', async () => {
      // Anna works at City Hall only; Valkea leads.
      open('/?date=2026-12-01&places=2&people=2&lead=places');
      await screen.findByRole('table');

      expect(screen.getByRole('button', { name: 'Employees: Anna Korhonen' })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /^Employees/ }));
      expect(screen.getByRole('checkbox', { name: 'Anna Korhonen' })).toBeChecked();
      // Only the shift at Valkea that still needs people shows, as for any person without shifts there.
      expect(cardIds()).toEqual([12]);
    });

    it('takes only the chosen people off, off only the shifts on screen', async () => {
      setToday('2026-11-29');
      const fake = open('/?date=2026-12-01&places=1&people=2', manager, {
        'POST /api/assignments/clear': { body: { clearedShifts: 2 } },
      });
      await userEvent.click(await screen.findByRole('button', { name: 'Clear all shifts' }));
      expect(screen.getByText(/Only Anna Korhonen will be taken off them\./)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Clear shifts' }));

      const clears = fake.mock.calls.filter(([url]) => String(url) === '/api/assignments/clear');
      // City Hall's shifts with Anna on them.
      expect(JSON.parse(String(clears[0]![1]!.body))).toEqual({ shiftIds: [11, 14], employeeIds: [2] });
    });

    it('leaves the filled shifts that the unfilled filter hides', async () => {
      setToday('2026-11-29');
      const fake = open('/?date=2026-12-01', manager, { 'POST /api/assignments/clear': { body: { clearedShifts: 1 } } });
      await userEvent.click(await screen.findByRole('button', { name: /unfilled$/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Clear all shifts' }));
      await userEvent.click(screen.getByRole('button', { name: 'Clear shifts' }));

      const clears = fake.mock.calls.filter(([url]) => String(url) === '/api/assignments/clear');
      // Shift 12 is half filled; 11, 14 and 15 are filled and hidden.
      expect(JSON.parse(String(clears[0]![1]!.body))).toEqual({ shiftIds: [12] });
    });

    it('hands the lead over when the leading filter is emptied', async () => {
      open('/?date=2026-12-01&places=2&people=3&lead=places');
      await screen.findByRole('table');
      await choose(/^Locations/, 'Valkea');

      // Mikko alone now leads: the location list offers only where he works.
      expect(await options(/^Locations/)).toEqual(['Valkea']);
    });

    it('clears every filter at once, and is off with none on', async () => {
      open('/?date=2026-12-01&people=3&places=2');
      await screen.findByRole('table');
      await userEvent.click(screen.getByRole('button', { name: '1 unfilled' }));

      await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));

      expect(screen.getByRole('button', { name: 'Employees: All employees' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Locations: All locations' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /unfilled$/ })).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByRole('button', { name: 'Clear all filters' })).toBeDisabled();
    });

    it('puts a red Clear all shifts by the arrows', async () => {
      open('/?date=2026-12-01');
      const button = await screen.findByRole('button', { name: 'Clear all shifts' });
      expect(button).toHaveClass('danger');
      expect(button.nextElementSibling).toHaveAccessibleName('Previous week');
    });

    it('is not offered in the Employee view, where it changes nothing', async () => {
      open('/?date=2026-12-01&view=employee&places=1');
      await screen.findByRole('table');
      expect(screen.queryByRole('button', { name: /^Locations/ })).not.toBeInTheDocument();
      expect(cardIds()).toContain(15);
    });
  });

  describe('filtering by employee', () => {
    const cards = () => [...document.querySelectorAll('[data-shift-id]')].map((c) => Number(c.getAttribute('data-shift-id')));
    const people = () => screen.getAllByRole('rowheader').map((h) => h.textContent);

    it("shows only the chosen people's shifts in the Location view", async () => {
      open('/?date=2026-12-01');
      await screen.findByRole('table');
      await userEvent.click(screen.getByRole('button', { name: /^Employees/ }));
      await userEvent.click(screen.getByRole('checkbox', { name: 'Anna Korhonen' }));

      // Shifts that still need people (12 and 13) stay, so they can be filled.
      expect(cards()).toEqual([11, 13, 14, 12]);

      await userEvent.click(screen.getByRole('checkbox', { name: 'Sanna Heikkinen' }));
      expect(cards()).toEqual([11, 13, 14, 12, 15]);
    });

    it('ignores ids in the address that are no employee', async () => {
      open('/?date=2026-12-01&view=employee&people=999');
      await screen.findByRole('table');
      expect(screen.getByRole('button', { name: /^Employees/ })).toHaveTextContent('All employees');
      expect(people().join()).toMatch(/Anna Korhonen/);
    });

    it('counts only the chosen people as absent', async () => {
      open('/?date=2026-12-01&view=employee&people=2');
      await screen.findByRole('table');
      expect(screen.queryByRole('button', { name: /absent$/ })).not.toBeInTheDocument();
    });

    it("offers only the chosen people in the month's Show list, and forgets anyone else", async () => {
      open('/?date=2026-12-01&view=employee&range=month&people=2&focus=3');
      await screen.findByRole('button', { name: 'Show week of 1.12' });
      const show = screen.getByRole('combobox', { name: 'Show' });
      expect(show).toHaveValue('all');
      expect(within(show).getAllByRole('option').map((o) => o.textContent)).toEqual(['All employees', 'Anna Korhonen']);
    });

    it('reads the choice from the address, and shows only those people in the Employee view', async () => {
      open('/?date=2026-12-01&view=employee&people=3,4');
      await screen.findByRole('table');
      expect(screen.getByRole('button', { name: /^Employees/ })).toHaveTextContent('2 employees');
      expect(people().filter((p) => !p?.startsWith(' '))[0]).toMatch(/Mikko Virtanen/);
      expect(people().join()).not.toMatch(/Anna Korhonen/);
    });

    it('keeps the choice when switching views', async () => {
      open('/?date=2026-12-01&people=2');
      await screen.findByRole('table');
      await userEvent.click(within(screen.getByRole('complementary', { name: 'Sidebar' })).getByRole('button', { name: 'Employee' }));
      expect(screen.getByRole('button', { name: /^Employees/ })).toHaveTextContent('Anna Korhonen');
    });
  });

  describe('sorting the Employee view by hours', () => {
    // Week 49: Anna 5 h, Mikko 3 h, Sanna 2.5 h.
    const order = () =>
      screen
        .getAllByRole('rowheader')
        .map((h) => within(h).queryByRole('button')?.textContent)
        .filter(Boolean);

    const sortButton = () => screen.getByRole('button', { name: /^Sort by hours/ });
    const nameHeader = () => screen.getAllByRole('columnheader')[0]!;

    it('sorts fewest first on the first click, most first on the second, by name on the third', async () => {
      open('/?date=2026-12-01&view=employee');
      await screen.findByRole('table');
      expect(order()).toEqual(['Anna Korhonen', 'Mikko Virtanen', 'Sanna Heikkinen']);
      expect(nameHeader()).not.toHaveAttribute('aria-sort');

      await userEvent.click(sortButton());
      expect(order()).toEqual(['Sanna Heikkinen', 'Mikko Virtanen', 'Anna Korhonen']);
      expect(nameHeader()).toHaveAttribute('aria-sort', 'ascending');

      await userEvent.click(sortButton());
      expect(order()).toEqual(['Anna Korhonen', 'Mikko Virtanen', 'Sanna Heikkinen']);
      expect(nameHeader()).toHaveAttribute('aria-sort', 'descending');

      await userEvent.click(sortButton());
      expect(nameHeader()).not.toHaveAttribute('aria-sort');
    });

    it('sits in the top left corner of the grid, in the Employee view only', async () => {
      open('/?date=2026-12-01&view=employee');
      await screen.findByRole('table');
      expect(within(nameHeader()).getByRole('button', { name: /^Sort by hours/ })).toBeInTheDocument();
      expect(screen.queryByRole('combobox', { name: 'Sort' })).not.toBeInTheDocument();

      await userEvent.click(within(screen.getByRole('complementary', { name: 'Sidebar' })).getByRole('button', { name: 'Location' }));
      expect(screen.queryByRole('button', { name: /^Sort by hours/ })).not.toBeInTheDocument();
    });
  });
});
