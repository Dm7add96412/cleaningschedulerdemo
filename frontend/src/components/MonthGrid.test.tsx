import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ScheduleDto } from '@shared/dto';
import { employees, locations, makeShift, manager, sanna, schedule } from '../test/fixtures';
import { MonthGrid } from './MonthGrid';

/** 1.12 has three shifts, one of them partly staffed. Anna works two of them. */
const month: ScheduleDto = {
  ...schedule,
  to: '2027-01-03',
  shifts: [
    makeShift(11, 1, '2026-12-01', [2]),
    makeShift(12, 2, '2026-12-01', [3], { requiredStaff: 2 }),
    makeShift(16, 1, '2026-12-01', [2], { startTime: '09:00', endTime: '11:00' }),
    makeShift(13, 1, '2026-12-02', [2]),
    makeShift(15, 2, '2026-12-04', [4]),
  ],
};

function renderGrid(overrides: Partial<ComponentProps<typeof MonthGrid>> = {}) {
  const props: ComponentProps<typeof MonthGrid> = {
    view: 'location',
    date: '2026-12-15',
    focus: 'all',
    schedule: month,
    locations,
    employees,
    me: manager,
    onlyUnfilled: false,
    onlyAbsent: false,
    onShiftClick: vi.fn(),
    onDayClick: vi.fn(),
    onAbsenceClick: vi.fn(),
    ...overrides,
  };
  render(<MonthGrid {...props} />);
  return props;
}

const cell = (date: string) => screen.getByTestId(`day-${date}`);
const cardIds = (container: HTMLElement = document.body) =>
  within(container)
    .queryAllByRole('button')
    .map((b) => b.dataset.shiftId)
    .filter(Boolean);

describe('MonthGrid', () => {
  it('shows whole weeks, dimming the days outside the month', () => {
    renderGrid();
    expect(screen.getAllByTestId(/^day-/)).toHaveLength(35);
    expect(cell('2026-11-30')).toHaveClass('outside');
    expect(cell('2026-12-01')).not.toHaveClass('outside');
    expect(cell('2027-01-03')).toHaveClass('outside');
  });

  it('summarises shifts per day, counting partly staffed ones as unfilled', () => {
    renderGrid();
    expect(cell('2026-12-01')).toHaveTextContent('3 shifts · 1 unfilled');
    expect(within(cell('2026-12-01')).getByLabelText('Has unfilled shifts')).toBeInTheDocument();
    expect(cell('2026-12-02')).toHaveTextContent('1 shift · 0 unfilled');
    expect(within(cell('2026-12-02')).queryByLabelText('Has unfilled shifts')).not.toBeInTheDocument();
    expect(cell('2026-12-01')).toHaveClass('open');
    expect(cell('2026-12-02')).not.toHaveClass('open');
    expect(cell('2026-12-08')).not.toHaveTextContent('shift');
    expect(cardIds()).toEqual([]);
  });

  it('summarises people working and absent in the employee view', () => {
    renderGrid({ view: 'employee' });
    // Anna has two shifts on 1.12 but is one person.
    expect(cell('2026-12-01')).toHaveTextContent('2 working · 0 absent');
    expect(cell('2026-12-02')).toHaveTextContent('1 working · 1 absent');
  });

  it("shows only the chosen location's shifts", () => {
    renderGrid({ focus: 2 });
    expect(cardIds()).toEqual(['12', '15']);
    expect(cardIds(cell('2026-12-01'))).toEqual(['12']);
  });

  it("shows the chosen employee's shifts and absence", async () => {
    const props = renderGrid({ view: 'employee', focus: 3 });
    expect(cardIds()).toEqual(['12']);
    expect(cell('2026-12-01')).toHaveTextContent('Valkea');
    const band = within(cell('2026-12-02')).getByRole('button', { name: 'Holiday' });
    await userEvent.click(band);
    expect(props.onAbsenceClick).toHaveBeenCalledWith(month.absences[0]);
  });

  it("does not show other people's absences when one employee is chosen", () => {
    renderGrid({ view: 'employee', focus: 2 });
    expect(screen.queryByText('Holiday')).not.toBeInTheDocument();
  });

  it('does not make absences clickable for an employee', () => {
    renderGrid({ view: 'employee', focus: 3, me: sanna });
    expect(screen.queryByRole('button', { name: 'Holiday' })).not.toBeInTheDocument();
  });

  it.each(['location', 'employee'] as const)(
    'filters the %s summaries down to the days with unfilled shifts',
    (view) => {
      renderGrid({ view, onlyUnfilled: true });
      expect(cell('2026-12-01')).toHaveTextContent('1 unfilled');
      expect(cell('2026-12-01')).not.toHaveTextContent(/shifts|working/);
      expect(within(cell('2026-12-01')).getByLabelText('Has unfilled shifts')).toBeInTheDocument();
      // Everything on 2.12 is filled, even though someone is absent that day.
      expect(cell('2026-12-02')).not.toHaveTextContent(/shift|working|unfilled/);
    },
  );

  it('can show only the chosen shifts that still need people', () => {
    renderGrid({ focus: 2, onlyUnfilled: true });
    expect(cardIds()).toEqual(['12']);
  });

  it('opens a shift from a card and a week from a day number', async () => {
    const props = renderGrid({ focus: 2 });
    await userEvent.click(within(cell('2026-12-04')).getByRole('button', { name: /06:00/ }));
    expect(props.onShiftClick).toHaveBeenCalledWith(15);
    await userEvent.click(screen.getByRole('button', { name: 'Show week of 9.12' }));
    expect(props.onDayClick).toHaveBeenCalledWith('2026-12-09');
  });

  it('names only the others on cards when one employee is chosen', () => {
    const shared = { ...month, shifts: [makeShift(12, 2, '2026-12-01', [3, 2], { requiredStaff: 2 })] };
    renderGrid({ view: 'employee', focus: 3, schedule: shared });
    const shiftCard = within(cell('2026-12-01')).getByRole('button', { name: /06:00/ });
    expect(shiftCard).toHaveTextContent(/^06:00–08:30ValkeaWithAnna Korhonen$/);
    expect(within(cell('2026-12-02')).getByRole('button', { name: 'Holiday' })).toHaveClass('tall');
  });

  it('keeps every name when one location is chosen', () => {
    renderGrid({ focus: 2 });
    expect(cell('2026-12-01')).toHaveTextContent('Mikko Virtanen');
    expect(screen.queryByText('With')).not.toBeInTheDocument();
  });

  describe('only absent people', () => {
    it('names who is absent on each day, in place of the summaries', () => {
      renderGrid({ view: 'employee', onlyAbsent: true });
      expect(within(cell('2026-12-02')).getByRole('button', { name: 'Holiday · Mikko Virtanen' })).toBeInTheDocument();
      expect(cell('2026-12-03')).toHaveTextContent('Holiday · Mikko Virtanen');
      // A list of names, so these stay small.
      expect(within(cell('2026-12-02')).getByRole('button', { name: /Holiday/ })).not.toHaveClass('tall');
      expect(cell('2026-12-01')).not.toHaveTextContent(/working|Mikko/);
      expect(screen.queryByText(/working/)).not.toBeInTheDocument();
      expect(screen.queryByText('No one is absent this month.')).not.toBeInTheDocument();
    });

    it('opens an absence from its name', async () => {
      const props = renderGrid({ view: 'employee', onlyAbsent: true });
      await userEvent.click(within(cell('2026-12-02')).getByRole('button', { name: /Holiday/ }));
      expect(props.onAbsenceClick).toHaveBeenCalledWith(month.absences[0]);
    });

    it("shows only the chosen employee's absence, without shift cards", () => {
      renderGrid({ view: 'employee', onlyAbsent: true, focus: 3 });
      expect(screen.getAllByRole('button', { name: 'Holiday' })).toHaveLength(2);
      expect(cardIds()).toEqual([]);
    });

    it('says so when nobody is absent that month, ignoring the neighbouring days', () => {
      const november = { ...month.absences[0]!, startDate: '2026-11-30', endDate: '2026-11-30' };
      renderGrid({ view: 'employee', onlyAbsent: true, schedule: { ...month, absences: [november] } });
      expect(screen.getByText('No one is absent this month.')).toBeInTheDocument();
    });
  });

  it('treats a focus that matches nothing as showing everything', () => {
    renderGrid({ focus: 999 });
    expect(cell('2026-12-01')).toHaveTextContent('3 shifts');
  });
});
