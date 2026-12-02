import { focusManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AutofillPreviewDto, SuggestionDto } from '@shared/dto';
import { locations, makeShift, schedule } from '../test/fixtures';
import { mockFetch, renderWithProviders, stall, sentBodies } from '../test/utils';
import { AutofillPanel } from './AutofillPanel';

const person = (employeeId: number, name: string, extra: Partial<SuggestionDto> = {}): SuggestionDto => ({
  employeeId,
  name,
  color: '#000000',
  available: true,
  weekHours: 5,
  workedHereBefore: false,
  travelWarning: null,
  reasons: [],
  ...extra,
});

const tight = 'Tight trip: City Hall → Valkea, ~9 min by bike, 0 min between';
// Shift 12: Valkea Tue 1.12 06:00–09:00, 1 of 2. Shift 13: City Hall Wed 2.12, empty. Shift 16: nobody can.
const shifts = [...schedule.shifts, makeShift(16, 1, '2026-12-05')];
const preview: AutofillPreviewDto = {
  places: [
    {
      shiftId: 12,
      proposed: person(4, 'Sanna Heikkinen', { travelWarning: tight }),
      alternatives: [person(2, 'Anna Korhonen')],
    },
    { shiftId: 13, proposed: person(2, 'Anna Korhonen'), alternatives: [person(4, 'Sanna Heikkinen')] },
    { shiftId: 16, proposed: null, alternatives: [] },
  ],
};
const scope = { from: '2026-11-30', to: '2026-12-06' };

function renderPanel(routes: Parameters<typeof mockFetch>[0] = {}) {
  const fake = mockFetch({ 'POST /api/autofill/preview': { body: preview }, ...routes });
  const onClose = vi.fn();
  renderWithProviders(
    <AutofillPanel scope={scope} title="Week 49" shifts={shifts} locations={locations} onClose={onClose} />,
  );
  return { fake, onClose };
}

const rows = async () =>
  within(await screen.findByRole('list', { name: 'Proposed places' })).getAllByRole('listitem');

describe('AutofillPanel', () => {
  it('asks for proposals for the scope and lists one row per place', async () => {
    const { fake } = renderPanel();
    const [valkea, hall, nobody] = await rows();

    expect(sentBodies(fake, 'POST', '/api/autofill/preview')).toEqual([scope]);
    // A dialog in the middle of the screen that holds the focus, not the drawer on the right.
    expect(screen.getByRole('dialog', { name: 'Autofill · Week 49' })).toHaveAttribute('aria-modal', 'true');
    expect(valkea).toHaveTextContent('Tue 1.12 · 06:00–09:00 · Valkea');
    const choice = within(valkea!).getByRole('combobox');
    expect(choice).toHaveValue('4');
    expect(within(choice).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Sanna Heikkinen · 5 h · ⚠ tight trip',
      'Anna Korhonen · 5 h',
      'Leave open',
    ]);
    expect(valkea).toHaveTextContent(tight);
    expect(within(hall!).getByRole('combobox')).toHaveValue('2');
    expect(nobody).toHaveTextContent('No one available');
    expect(within(nobody!).queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign 2' })).toBeEnabled();
  });

  it('leaves a place open with ✕', async () => {
    renderPanel();
    const [, hall] = await rows();
    await userEvent.click(within(hall!).getByRole('button', { name: 'Leave open' }));
    expect(within(hall!).getByRole('combobox')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Assign 1' })).toBeInTheDocument();
  });

  it('assigns exactly the chosen people and closes', async () => {
    const { fake, onClose } = renderPanel({ 'POST /api/autofill/apply': { status: 201, body: [] } });
    const [valkea, hall] = await rows();
    await userEvent.selectOptions(within(valkea!).getByRole('combobox'), '2');
    await userEvent.selectOptions(within(hall!).getByRole('combobox'), '');

    await userEvent.click(screen.getByRole('button', { name: 'Assign 1' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sentBodies(fake, 'POST', '/api/autofill/apply')).toEqual([
      { assignments: [{ shiftId: 12, employeeId: 2 }] },
    ]);
  });

  it('shows why rows were refused, and stays open', async () => {
    const { onClose } = renderPanel({
      'POST /api/autofill/apply': {
        status: 409,
        body: {
          error: {
            code: 'AUTOFILL_CONFLICT',
            message: 'Some assignments could not be made',
            details: [{ shiftId: 13, employeeId: 2, reasons: ['Busy: Valkea 06:00–09:00'] }],
          },
        },
      },
    });
    const [, hall] = await rows();

    await userEvent.click(screen.getByRole('button', { name: 'Assign 2' }));

    expect(await within(hall!).findByText('Busy: Valkea 06:00–09:00')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Some assignments could not be made');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the proposals it showed while the manager edits, even when the window regains focus', async () => {
    const { fake } = renderPanel();
    const [valkea] = await rows();
    await userEvent.selectOptions(within(valkea!).getByRole('combobox'), '2');

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(sentBodies(fake, 'POST', '/api/autofill/preview')).toHaveLength(1);
    expect(within((await rows())[0]!).getByRole('combobox')).toHaveValue('2');
    focusManager.setFocused(undefined);
  });

  it('saves nothing on Cancel', async () => {
    const { fake, onClose } = renderPanel();
    await rows();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(sentBodies(fake, 'POST', '/api/autofill/apply')).toEqual([]);
  });

  it('shows a spinner while it looks for people', async () => {
    const { fake } = renderPanel();
    stall(fake, '/api/autofill/preview');
    expect(await screen.findByRole('status', { name: 'Finding people' })).toBeInTheDocument();
  });
});
