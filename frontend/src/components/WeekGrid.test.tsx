import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { weekDays } from '../lib/calendar';
import { employees, locations, makeShift, manager, sanna, schedule } from '../test/fixtures';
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
    onlyAbsent: false,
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
    expect(rows()).toHaveLength(6);
    expect(rowFor('Anna')).toHaveTextContent('5 / 37.5 h');
    expect(rowFor('Mikko')).toHaveTextContent('3 / 37.5 h');
  });

  it('gives each employee a morning row and an evening row', () => {
    renderGrid({ view: 'employee' });
    const [morning, evening] = rows().slice(0, 2);
    expect(morning).toHaveTextContent('Morning');
    expect(evening).toHaveTextContent('Evening');
    expect(evening).toHaveClass('second');
  });

  it('puts shifts that start before noon in the morning row and the others in the evening row', () => {
    const late = makeShift(21, 1, '2026-12-01', [2], { startTime: '17:00', endTime: '20:00' });
    renderGrid({ view: 'employee', schedule: { ...schedule, shifts: [...schedule.shifts, late] } });
    const [morning, evening] = [rows()[0]!, rows()[1]!];
    expect(within(morning).queryByRole('button', { name: /17:00/ })).not.toBeInTheDocument();
    expect(within(evening).getByRole('button', { name: /17:00/ })).toBeInTheDocument();
    expect(within(morning).getAllByRole('button', { name: /^0\d:/ }).length).toBeGreaterThan(0);
  });

  it('draws an absence as one box over the morning and evening rows', () => {
    renderGrid({ view: 'employee' });
    const morning = rowFor('Mikko');
    const evening = rows()[rows().indexOf(morning) + 1];
    expect(within(morning!).getAllByRole('button', { name: 'Holiday' })[0]).toHaveClass('span');
    expect(within(evening!).queryByRole('button', { name: 'Holiday' })).not.toBeInTheDocument();
  });

  it('has employee rows only, so a shift nobody has is not shown here', () => {
    renderGrid({ view: 'employee', me: sanna });
    expect(screen.queryByText('Open shifts')).not.toBeInTheDocument();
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
    expect(rows()[1]).toHaveClass('own');
    expect(rows()[2]).not.toHaveClass('own');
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

  it.each([
    ['the manager', { onMarkAbsent: vi.fn() }],
    ['an employee', { me: sanna }],
  ])("tints both rows of each person for %s with the colour of that person's badges", (_who, overrides) => {
    renderGrid({ view: 'employee', ...overrides });
    for (const employee of employees) {
      const own = rows().filter((row) => within(row).getByRole('rowheader').textContent?.includes(employee.name));
      expect(own).toHaveLength(2);
      for (const row of own) expect(row.style.getPropertyValue('--row-tint')).toBe(employee.color);
      // The name itself stays in the normal text colour.
      const header = within(own[0]!).getByRole('rowheader');
      expect(within(header).getByText(employee.name).style.color).toBe('');
    }
  });

  it('does not tint the rows in the location view', () => {
    renderGrid({ view: 'location' });
    for (const row of rows()) expect(row.style.getPropertyValue('--row-tint')).toBe('');
  });

  it('asks to mark an employee absent with one click on the name', async () => {
    const onMarkAbsent = vi.fn();
    renderGrid({ view: 'employee', onMarkAbsent });
    const name = screen.getByRole('button', { name: 'Anna Korhonen' });
    // Hovering says what the click does.
    expect(name).toHaveAttribute('title', 'Mark absent…');
    expect(name).toHaveAttribute('aria-haspopup', 'dialog');

    await userEvent.click(name);

    expect(onMarkAbsent).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('does not make names clickable otherwise', () => {
    renderGrid({ view: 'employee' });
    expect(screen.queryByRole('button', { name: 'Anna Korhonen' })).not.toBeInTheDocument();
  });
});

describe('WeekGrid, only absent people', () => {
  it('keeps just the rows of people absent this week, with all their days', () => {
    renderGrid({ view: 'employee', onlyAbsent: true });
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toHaveTextContent('Mikko Virtanen');
    expect(within(rows()[0]!).getAllByRole('button', { name: 'Holiday' })).toHaveLength(2);
    // Mikko's shift on a day outside the absence still shows, as do the weekly hours.
    expect(card(12)).toBeInTheDocument();
    expect(rows()[0]).toHaveTextContent('3 / 37.5 h');
  });

  it('ignores an absence outside the days shown', () => {
    const later = { ...schedule.absences[0]!, startDate: '2026-12-07', endDate: '2026-12-08' };
    renderGrid({ view: 'employee', onlyAbsent: true, schedule: { ...schedule, absences: [later] } });
    expect(screen.getByText('No one is absent this week.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('WeekGrid, names on employee view cards', () => {
  /** Anna and Mikko share shift 12. Anna is alone on 11, and alone on the two-person shift 17. */
  const shared = {
    ...schedule,
    shifts: [
      makeShift(11, 1, '2026-12-01', [2]),
      makeShift(12, 2, '2026-12-01', [3, 2], { requiredStaff: 2 }),
      makeShift(17, 2, '2026-12-04', [2], { requiredStaff: 2 }),
    ],
    absences: schedule.absences,
  };
  const cardIn = (name: string, shiftId: number) =>
    cards(rowFor(name)).find((c) => c.dataset.shiftId === String(shiftId))!;

  it("leaves out the name of the person whose row it is", () => {
    renderGrid({ view: 'employee', schedule: shared });
    expect(cardIn('Anna', 11)).toHaveTextContent(/^06:00–08:30City Hall$/);
  });

  it('says who else is on the shift, after "With", in each person\'s row', () => {
    renderGrid({ view: 'employee', schedule: shared });
    expect(cardIn('Anna Korhonen', 12)).toHaveTextContent(/^06:00–08:30ValkeaWithMikko Virtanen$/);
    expect(cardIn('Mikko Virtanen', 12)).toHaveTextContent(/^06:00–08:30ValkeaWithAnna Korhonen$/);
    expect(within(cardIn('Anna Korhonen', 12)).getByText('With')).toBeInTheDocument();
  });

  it('shows no "With" when nobody else is on it, but keeps the staffing note', () => {
    renderGrid({ view: 'employee', schedule: shared });
    expect(cardIn('Anna', 17)).toHaveTextContent(/^06:00–08:30Valkea1\/2$/);
  });

  it('stacks the names one under another in both views', () => {
    renderGrid({ schedule: shared });
    expect(card(12).querySelector('.names')).toBeInTheDocument();
    renderGrid({ view: 'employee', schedule: shared });
    expect(screen.getAllByText('With')[0].nextElementSibling).toHaveClass('names');
  });

  it('keeps every name, without "With", in the location view', () => {
    renderGrid({ schedule: shared });
    expect(card(12)).toHaveTextContent('Mikko Virtanen');
    expect(card(12)).toHaveTextContent('Anna Korhonen');
    expect(screen.queryByText('With')).not.toBeInTheDocument();
  });

  it('gives cards and absence boxes the same height in the employee view', () => {
    renderGrid({ view: 'employee', schedule: shared });
    for (const shiftCard of cards()) expect(shiftCard).toHaveClass('inRow');
    for (const box of screen.getAllByRole('button', { name: 'Holiday' })) expect(box).toHaveClass('tall');
  });

  it('gives the box an employee cannot click the same size', () => {
    renderGrid({ view: 'employee', me: sanna, schedule: shared });
    for (const box of screen.getAllByText('Holiday')) expect(box).toHaveClass('tall');
  });
});

describe('WeekGrid, tight bike trips', () => {
  /** Anna: City Hall 06:00–08:30, then Valkea from 08:30. */
  const message = 'Tight trip: City Hall → Valkea, ~9 min by bike, 0 min between';
  const tight = {
    ...schedule,
    shifts: [
      makeShift(11, 1, '2026-12-01', [2]),
      makeShift(18, 2, '2026-12-01', [2], { startTime: '08:30', endTime: '10:00' }),
      makeShift(19, 1, '2026-12-02', [3]),
    ],
    travelWarnings: [
      { employeeId: 2, fromShiftId: 11, toShiftId: 18, neededMinutes: 9, gapMinutes: 0, message },
    ],
  };

  it("marks both shifts in the person's row, with the reason in the tooltip", () => {
    renderGrid({ view: 'employee', schedule: tight });
    for (const id of [11, 18]) {
      const shown = cards(rowFor('Anna')).find((c) => c.dataset.shiftId === String(id))!;
      expect(within(shown).getByLabelText('Tight trip')).toBeInTheDocument();
      expect(shown.title).toContain(message);
    }
    expect(within(card(19)).queryByLabelText('Tight trip')).not.toBeInTheDocument();
  });

  it('names the person in the location view', () => {
    renderGrid({ schedule: tight });
    expect(within(card(11)).getByLabelText('Tight trip')).toBeInTheDocument();
    expect(card(11).title).toBe(`Anna Korhonen: ${message}`);
    expect(card(19).title).toBe('');
  });
});

describe('WeekGrid, dragging rows', () => {
  const headerNames = () => rows().map((row) => within(row).getByRole('rowheader').textContent);
  const drag = (from: string, to: string) => {
    const header = within(rowFor(from)).getByRole('rowheader');
    const target = rowFor(to);
    fireEvent.dragStart(header, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    fireEvent.dragOver(target, { dataTransfer: { dropEffect: '' } });
    fireEvent.drop(target, { dataTransfer: {} });
  };

  it('orders the location rows as given, and reports a dragged row moved down past another', () => {
    const props = renderGrid({ onReorder: vi.fn(), order: [2, 1] });
    expect(headerNames()).toEqual(['Valkea', 'City Hall']);

    drag('Valkea', 'City Hall');

    expect(props.onReorder).toHaveBeenCalledWith([1, 2]);
  });

  it("moves both of a person's rows, starting from the order by hours", () => {
    // By most hours: Anna 5 h, Mikko 3 h, Sanna 2.5 h.
    const props = renderGrid({ view: 'employee', sort: 'most', onSort: vi.fn(), onReorder: vi.fn() });

    drag('Anna Korhonen', 'Sanna Heikkinen');

    expect(props.onReorder).toHaveBeenCalledWith([3, 4, 2]);
  });

  it("marks one line where a person's rows would land: above the first going up, below the last going down", () => {
    renderGrid({ view: 'employee', onReorder: vi.fn() });
    const marks = () =>
      rows().flatMap((r, i) =>
        r.classList.contains('dropBefore') ? [`${i} above`] : r.classList.contains('dropAfter') ? [`${i} below`] : [],
      );
    // Rows: Anna 0-1, Mikko 2-3, Sanna 4-5.
    const header = (i: number) => within(rows()[i]!).getByRole('rowheader');
    fireEvent.dragStart(header(0), { dataTransfer: { setData: vi.fn() } });
    fireEvent.dragOver(rows()[2]!, { dataTransfer: {} });
    expect(marks()).toEqual(['3 below']);

    fireEvent.dragStart(header(4), { dataTransfer: { setData: vi.fn() } });
    fireEvent.dragOver(rows()[3]!, { dataTransfer: {} });
    expect(marks()).toEqual(['2 above']);
  });

  it('shows the rows of the employee view in the dragged order', () => {
    renderGrid({ view: 'employee', order: [4, 2, 3] });
    expect(rows().filter((_, i) => i % 2 === 0).map((r) => within(r).getByRole('rowheader').textContent)).toEqual([
      expect.stringContaining('Sanna'),
      expect.stringContaining('Anna'),
      expect.stringContaining('Mikko'),
    ]);
  });

  it('centres the location names', () => {
    renderGrid();
    expect(within(rows()[0]!).getByRole('rowheader')).toHaveClass('centered');
  });

  it('offers Reset only when the rows are out of the default order', () => {
    renderGrid({ onReset: vi.fn() });
    expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
  });

  it('resets a dragged order', async () => {
    const props = renderGrid({ onReset: vi.fn(), order: [locations[1]!.id] });
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(props.onReset).toHaveBeenCalled();
  });
});
