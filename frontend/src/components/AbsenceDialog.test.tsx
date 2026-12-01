import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { employees, makeShift } from '../test/fixtures';
import { mockFetch, renderWithProviders, sentBodies } from '../test/utils';
import { AbsenceDialog } from './AbsenceDialog';

const mikko = employees[1]!;
const freed = [makeShift(21, 1, '2026-12-01'), makeShift(22, 1, '2026-12-02')];
const result = {
  absence: { id: 9, employeeId: 3, type: 'holiday', startDate: '2026-12-01', endDate: '2026-12-02', note: null },
  freedShifts: freed,
};

beforeEach(() => {
  // "Today" is fixed; timers stay real so that user events and queries still run.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 1, 12));
});
afterEach(() => vi.useRealTimers());

function renderDialog(routes: Parameters<typeof mockFetch>[0] = {}) {
  const fake = mockFetch({ 'GET /api/absences/preview': { body: freed }, ...routes });
  const props = { onClose: vi.fn(), onCreated: vi.fn() };
  renderWithProviders(<AbsenceDialog employee={mikko} {...props} />);
  return { fake, ...props };
}

const start = () => screen.getByLabelText('Start date');
const end = () => screen.getByLabelText('End date');
const confirm = () => screen.getByRole('button', { name: 'Confirm' });
const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

describe('AbsenceDialog', () => {
  it('starts as one day of sick leave today', () => {
    renderDialog();
    expect(screen.getByRole('dialog', { name: 'Mark Mikko Virtanen absent' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Sick leave' })).toBeChecked();
    expect(start()).toHaveValue('2026-12-01');
    expect(end()).toHaveValue('2026-12-01');
  });

  it('moves the end date with the start date until the end date is edited', () => {
    renderDialog();
    change(start(), '2026-12-03');
    expect(end()).toHaveValue('2026-12-03');
    change(end(), '2026-12-05');
    change(start(), '2026-12-04');
    expect(end()).toHaveValue('2026-12-05');
  });

  it('cannot be confirmed with an end before the start', () => {
    renderDialog();
    change(start(), '2026-12-03');
    change(end(), '2026-12-02');
    expect(confirm()).toBeDisabled();
    expect(screen.getByText('The end date is before the start date.')).toBeInTheDocument();
  });

  it('cannot be confirmed with a date missing', () => {
    renderDialog();
    change(start(), '');
    expect(confirm()).toBeDisabled();
  });

  it('previews how many shifts will be removed', async () => {
    const { fake } = renderDialog();
    change(end(), '2026-12-02');
    expect(await screen.findByText('This will remove 2 shifts')).toBeInTheDocument();
    expect(fake.mock.calls.map(([url]) => String(url))).toContain(
      '/api/absences/preview?employeeId=3&startDate=2026-12-01&endDate=2026-12-02',
    );
  });

  it('uses the singular for one shift', async () => {
    renderDialog({ 'GET /api/absences/preview': { body: [freed[0]] } });
    expect(await screen.findByText('This will remove 1 shift')).toBeInTheDocument();
  });

  it('records the absence and hands back the freed shifts', async () => {
    const { fake, onCreated } = renderDialog({ 'POST /api/absences': { status: 201, body: result } });
    await userEvent.click(screen.getByRole('radio', { name: 'Holiday' }));
    change(end(), '2026-12-02');
    await userEvent.click(confirm());

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(result));
    expect(sentBodies(fake, 'POST', '/api/absences')).toEqual([
      { employeeId: 3, type: 'holiday', startDate: '2026-12-01', endDate: '2026-12-02' },
    ]);
  });

  it('sends a note when one is written', async () => {
    const { fake } = renderDialog({ 'POST /api/absences': { status: 201, body: result } });
    await userEvent.type(screen.getByLabelText('Note (optional)'), 'Flu');
    await userEvent.click(confirm());
    await waitFor(() => expect(sentBodies(fake, 'POST', '/api/absences')[0]).toMatchObject({ note: 'Flu' }));
  });

  it("stays open and shows the server's message on failure", async () => {
    const { onCreated } = renderDialog({
      'POST /api/absences': { status: 400, body: { error: { code: 'VALIDATION_ERROR', message: 'Nope' } } },
    });
    await userEvent.click(confirm());
    expect(await screen.findByRole('alert')).toHaveTextContent('Nope');
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('can be cancelled', async () => {
    const { onClose } = renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
