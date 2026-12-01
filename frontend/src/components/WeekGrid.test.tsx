import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { weekDays } from '../lib/calendar';
import { employees, locations, manager, sanna, schedule } from '../test/fixtures';
import { WeekGrid } from './WeekGrid';

function renderGrid(overrides: Partial<ComponentProps<typeof WeekGrid>> = {}) {
  const props: ComponentProps<typeof WeekGrid> = {
    view: 'location',
    days: weekDays('2026-12-01'),
    schedule,
    locations,
    employees,
    me: manager,
    onlyUnfilled: false,
    onShiftClick: vi.fn(),
    onAbsenceClick: vi.fn(),
    ...overrides,
  };
  render(<WeekGrid {...props} />);
  return props;
}

/** The body rows; the first row holds the day headers. */
const rows = () => screen.getAllByRole('row').slice(1);
const rowFor = (name: string) =>
  rows().find((row) => within(row).getByRole('rowheader').textContent?.includes(name))!;
const cards = (container: HTMLElement = document.body) =>
  within(container)
    .queryAllByRole('button')
    .filter((button) => button.dataset.shiftId);
const card = (shiftId: number) => cards().find((c) => c.dataset.shiftId === String(shiftId))!;

describe('WeekGrid, location view', () => {
  it('has a day column for each day and a row for each location', () => {
    renderGrid();
    expect(screen.getAllByRole('columnheader').slice(1).map((h) => h.textContent)).toEqual([
      'Mon 30.11',
      'Tue 1.12',
      'Wed 2.12',
      'Thu 3.12',
      'Fri 4.12',
      'Sat 5.12',
      'Sun 6.12',
    ]);
    expect(rows()).toHaveLength(2);
    expect(cards(rowFor('City Hall'))).toHaveLength(3);
    expect(cards(rowFor('Valkea'))).toHaveLength(2);
  });

  it('shows the times and names, and marks how well each shift is staffed', () => {
    renderGrid();
    expect(card(11)).toHaveTextContent('06:00–08:30');
    expect(card(11)).toHaveTextContent('Anna Korhonen');
    expect(card(11)).toHaveClass('filled');
    expect(card(12)).toHaveClass('partial');
    expect(card(12)).toHaveTextContent('1/2');
    expect(card(13)).toHaveClass('unfilled');
    expect(card(13)).toHaveTextContent('Unfilled');
  });

  it('can show only the shifts that still need people', () => {
    renderGrid({ onlyUnfilled: true });
    expect(cards().map((c) => c.dataset.shiftId)).toEqual(['13', '12']);
  });

  it('reports which shift was clicked', async () => {
    const props = renderGrid();
    await userEvent.click(card(13));
    expect(props.onShiftClick).toHaveBeenCalledWith(13);
  });
});

describe('WeekGrid, employee view', () => {
  it('has a row per employee with the weekly hours', () => {
    renderGrid({ view: 'employee' });
    expect(rows()).toHaveLength(3);
    expect(rowFor('Anna')).toHaveTextContent('5 / 37.5 h');
    expect(rowFor('Mikko')).toHaveTextContent('3 / 37.5 h');
  });

  it('has only employee rows: open shifts have their own view', () => {
    renderGrid({ view: 'employee', me: sanna });
    expect(screen.queryByText('Open shifts')).not.toBeInTheDocument();
    // Shift 13 has nobody on it, so no employee row can show it.
    expect(card(13)).toBeUndefined();
  });

  it('labels each card with its location', () => {
    renderGrid({ view: 'employee' });
    expect(cards(rowFor('Anna'))[0]).toHaveTextContent('City Hall');
  });

  it("puts a logged-in employee's own row first and highlights their shifts", () => {
    renderGrid({ view: 'employee', me: sanna });
    expect(rows()[0]).toHaveTextContent('Sanna Heikkinen');
    expect(rows()[0]).toHaveClass('own');
    expect(rows()[1]).not.toHaveClass('own');
    expect(card(15)).toHaveClass('mine');
    expect(card(11)).not.toHaveClass('mine');
  });

  it('highlights an employee in the location view too', () => {
    renderGrid({ me: sanna });
    expect(card(15)).toHaveClass('mine');
  });

  it('shows a holiday band on each day of the absence', () => {
    renderGrid({ view: 'employee' });
    const bands = within(rowFor('Mikko')).getAllByRole('button', { name: 'Holiday' });
    expect(bands).toHaveLength(2);
    expect(bands[0]).toHaveClass('holiday');
  });

  it('shows a masked absence as "Absent"', () => {
    const masked = { ...schedule, absences: [{ ...schedule.absences[0]!, type: 'absent' as const }] };
    renderGrid({ view: 'employee', me: sanna, schedule: masked });
    expect(within(rowFor('Mikko')).getAllByText('Absent')).toHaveLength(2);
    expect(screen.queryByText('Holiday')).not.toBeInTheDocument();
  });

  it('reports which absence was clicked, for the manager', async () => {
    const props = renderGrid({ view: 'employee' });
    await userEvent.click(within(rowFor('Mikko')).getAllByRole('button', { name: 'Holiday' })[0]!);
    expect(props.onAbsenceClick).toHaveBeenCalledWith(schedule.absences[0]);
  });

  it('does not make absences clickable for an employee', () => {
    renderGrid({ view: 'employee', me: sanna });
    expect(screen.queryByRole('button', { name: 'Holiday' })).not.toBeInTheDocument();
  });

  it('offers "Mark absent…" in the employee menu when allowed', async () => {
    const onEmployeeMenu = vi.fn();
    renderGrid({ view: 'employee', onEmployeeMenu });
    await userEvent.click(screen.getByRole('button', { name: 'Anna Korhonen' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Mark absent…' }));
    expect(onEmployeeMenu).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('has no employee menu otherwise', () => {
    renderGrid({ view: 'employee' });
    expect(screen.queryByRole('button', { name: 'Anna Korhonen' })).not.toBeInTheDocument();
  });
});

describe('WeekGrid, open shifts view', () => {
  it('has one row with every shift that still needs people, labelled with its location', () => {
    renderGrid({ view: 'open' });
    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]!).getByRole('rowheader')).toHaveTextContent('Open shifts');
    expect(cards().map((c) => c.dataset.shiftId)).toEqual(['12', '13']);
    expect(card(12)).toHaveTextContent('Valkea');
    expect(card(12)).toHaveClass('partial');
    expect(card(13)).toHaveTextContent('City Hall');
    expect(card(13)).toHaveClass('unfilled');
  });

  it('opens a shift from its card', async () => {
    const props = renderGrid({ view: 'open', me: sanna });
    await userEvent.click(card(13));
    expect(props.onShiftClick).toHaveBeenCalledWith(13);
  });

  it('says so when nothing is open', () => {
    renderGrid({ view: 'open', schedule: { ...schedule, shifts: [schedule.shifts[0]!] } });
    expect(screen.getByText('No open shifts this week.')).toBeInTheDocument();
    expect(cards()).toEqual([]);
  });
});
