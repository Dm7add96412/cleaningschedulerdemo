import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockFetch, renderWithProviders } from '../test/utils';
import { DatePicker } from './DatePicker';

const open = (range: 'week' | 'month', date = '2026-12-02', openDates: string[] = []) => {
  const fake = mockFetch({ 'GET /api/schedule/open-days': { body: { dates: openDates } } });
  const onPick = vi.fn();
  const onClose = vi.fn();
  renderWithProviders(<DatePicker range={range} date={date} onPick={onPick} onClose={onClose} />);
  return { fake, onPick, onClose, dialog: screen.getByRole('dialog', { name: 'Choose a date' }) };
};

describe('DatePicker in the week range', () => {
  it("shows the month's weeks with their numbers, the current one marked", () => {
    const { dialog } = open('week');
    expect(within(dialog).getByText('December 2026')).toBeInTheDocument();
    const weeks = within(dialog).getAllByRole('button', { name: /^Week \d+/ });
    expect(weeks.map((w) => w.getAttribute('aria-label'))).toEqual([
      'Week 49 · 30 Nov – 6 Dec 2026',
      'Week 50 · 7 Dec – 13 Dec 2026',
      'Week 51 · 14 Dec – 20 Dec 2026',
      'Week 52 · 21 Dec – 27 Dec 2026',
      'Week 53 · 28 Dec 2026 – 3 Jan 2027',
    ]);
    expect(weeks[0]).toHaveAttribute('aria-current', 'true');
    expect(weeks[1]).not.toHaveAttribute('aria-current');
  });

  it('picks a week by its Monday', async () => {
    const { dialog, onPick } = open('week');
    await userEvent.click(within(dialog).getByRole('button', { name: /^Week 51/ }));
    expect(onPick).toHaveBeenCalledWith('2026-12-14');
  });

  it('moves between months', async () => {
    const { dialog, onPick } = open('week');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next month' }));
    expect(within(dialog).getByText('January 2027')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /^Week 3 ·/ }));
    expect(onPick).toHaveBeenCalledWith('2027-01-18');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Previous month' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Previous month' }));
    expect(within(dialog).getByText('November 2026')).toBeInTheDocument();
  });
});

describe('DatePicker in the month range', () => {
  it("shows the year's months, the current one marked, and picks one by its first day", async () => {
    const { dialog, onPick } = open('month');
    expect(within(dialog).getByText('2026')).toBeInTheDocument();
    const months = within(dialog).getAllByRole('button', { name: /^[A-Z][a-z]+ 20\d\d$/ });
    expect(months).toHaveLength(12);
    expect(within(dialog).getByRole('button', { name: 'December 2026' })).toHaveAttribute('aria-current', 'true');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Next year' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'March 2027' }));
    expect(onPick).toHaveBeenCalledWith('2027-03-01');
  });
});

describe('DatePicker closing', () => {
  it('closes on Escape', async () => {
    const { onClose } = open('week');
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('closes on a click outside', async () => {
    const { onClose } = open('week');
    await userEvent.click(document.body);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('DatePicker marks where shifts still need people', () => {
  const urls = (fake: ReturnType<typeof mockFetch>) => fake.mock.calls.map(([u]) => String(u));
  const day = (dialog: HTMLElement, date: string) => dialog.querySelector(`[data-date="${date}"]`)!;

  it('in red on the days of the weeks shown', async () => {
    const { fake, dialog } = open('week', '2026-12-02', ['2026-12-01', '2026-12-17']);
    await waitFor(() => expect(day(dialog, '2026-12-01')).toHaveAttribute('data-open'));
    expect(urls(fake)).toContain('/api/schedule/open-days?from=2026-11-30&to=2027-01-03');
    expect(day(dialog, '2026-12-17')).toHaveAttribute('data-open');
    expect(day(dialog, '2026-12-02')).not.toHaveAttribute('data-open');
    expect(within(dialog).getByRole('button', { name: /^Week 49/ })).toHaveAccessibleDescription('Shifts need people');
    expect(within(dialog).getByRole('button', { name: /^Week 50/ })).not.toHaveAccessibleDescription();
  });

  it('in red on the months of the year shown', async () => {
    const { fake, dialog } = open('month', '2026-12-02', ['2026-03-04', '2026-12-31']);
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'March 2026' })).toHaveAccessibleDescription('Shifts need people'),
    );
    expect(urls(fake)).toContain('/api/schedule/open-days?from=2026-01-01&to=2026-12-31');
    expect(within(dialog).getByRole('button', { name: 'December 2026' })).toHaveAttribute('data-open');
    expect(within(dialog).getByRole('button', { name: 'April 2026' })).not.toHaveAttribute('data-open');
  });
});
