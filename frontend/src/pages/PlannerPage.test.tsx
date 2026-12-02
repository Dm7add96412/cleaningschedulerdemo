import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PlannerPeriodsDto, PlannerPreviewDto, SuggestionDto } from '@shared/dto';
import { employees, locations, makeShift, manager } from '../test/fixtures';
import { mockFetch, renderWithProviders, sentBodies, stall } from '../test/utils';
import { PlannerPage } from './PlannerPage';

const WEEK_51 = { from: '2026-12-14', to: '2026-12-20' };
const WEEK_52 = { from: '2026-12-21', to: '2026-12-27' };
const JANUARY = { from: '2027-01-01', to: '2027-01-31' };

const periods = (nextWeekEmpty: PlannerPeriodsDto['nextWeekEmpty'] = null): PlannerPeriodsDto => ({
  weeks: [WEEK_51, WEEK_52],
  months: [JANUARY],
  nextWeekEmpty,
});

const person = (employeeId: number, weekHours: number): SuggestionDto => ({
  employeeId,
  name: employees.find((e) => e.id === employeeId)!.name,
  color: '#000',
  available: true,
  weekHours,
  workedHereBefore: false,
  travelWarning: null,
  reasons: [],
});

// Two 2.5 h shifts in week 51: Anna proposed for City Hall, Mikko for Valkea.
const shifts = [makeShift(101, 1, '2026-12-14'), makeShift(102, 2, '2026-12-15')];
const preview: PlannerPreviewDto = {
  previousHours: [
    { employeeId: 2, hours: 10 },
    { employeeId: 3, hours: 5 },
    { employeeId: 4, hours: 0 },
  ],
  places: [
    { shiftId: 101, proposed: person(2, 10), alternatives: [person(3, 5)] },
    { shiftId: 102, proposed: person(3, 5), alternatives: [person(4, 0), person(2, 12.5)] },
  ],
};

function setup(overrides: Record<string, unknown> = {}, nextWeekEmpty: PlannerPeriodsDto['nextWeekEmpty'] = null) {
  const fake = mockFetch({
    'GET /api/planner/periods': { body: periods(nextWeekEmpty) },
    'POST /api/planner/preview': { body: preview },
    'GET /api/schedule': { body: { from: WEEK_51.from, to: WEEK_51.to, shifts, absences: [], travelWarnings: [] } },
    'GET /api/locations': { body: locations },
    'GET /api/employees': { body: employees },
    'POST /api/autofill/apply': { status: 201, body: [] },
    ...overrides,
  });
  renderWithProviders(<PlannerPage me={manager} />);
  return fake;
}

const hoursOf = (name: string) =>
  within(screen.getByRole('table', { name: 'Hours' })).getByRole('row', { name: new RegExp(name) });

async function plan() {
  await userEvent.click(await screen.findByRole('radio', { name: /Week 51/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Plan automatically' }));
  await screen.findByRole('table', { name: 'Hours' });
}

const card = (shiftId: number) => document.querySelector<HTMLElement>(`[data-shift-id="${shiftId}"]`)!;

describe('PlannerPage', () => {
  it('offers the empty weeks, and the empty months on request', async () => {
    setup();
    expect(await screen.findByRole('radio', { name: /Week 51/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Week 52/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'Month' }));

    expect(screen.getByRole('radio', { name: 'January 2027' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /Week 51/ })).not.toBeInTheDocument();
  });

  it('says when next week has nobody planned', async () => {
    setup({}, WEEK_51);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Week 51 .* has nobody planned/);
  });

  it('plans the chosen period and shows the draft with everyone\'s hours', async () => {
    const fake = setup();
    await plan();

    expect(sentBodies(fake, 'POST', '/api/planner/preview')).toEqual([WEEK_51]);
    // One bar on top: the period on the left; the count, Discard and Approve on the right.
    const bar = screen.getByRole('heading', { level: 2, name: /Week 51/ }).parentElement!;
    expect(within(bar).getByText('Planning 2 shifts')).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Discard' })).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Approve shifts' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.getByText(/Draft/)).toBeInTheDocument();
    expect(within(card(101)).getByText('Anna Korhonen')).toBeInTheDocument();
    expect(within(card(102)).getByText('Mikko Virtanen')).toBeInTheDocument();
    expect(hoursOf('Anna Korhonen')).toHaveTextContent(/10 h\s*→\s*2\.5 h/);
    // Last period on the left, the arrow in the middle, this plan on the right, each in its own column.
    expect(within(hoursOf('Anna Korhonen')).getAllByRole('cell').map((c) => c.textContent)).toEqual(['10 h', '→', '2.5 h']);
    expect(
      within(screen.getByRole('table', { name: 'Hours' })).getAllByRole('columnheader').map((c) => c.textContent),
    ).toEqual(['Person', 'Last week', '', 'This plan']);
    expect(hoursOf('Mikko Virtanen')).toHaveTextContent(/5 h\s*→\s*2\.5 h/);
    expect(hoursOf('Sanna Heikkinen')).toHaveTextContent(/0 h\s*→\s*0 h/);
  });

  it('lets the manager choose someone else, or leave a place open', async () => {
    setup();
    await plan();

    await userEvent.click(card(102));
    const dialog = screen.getByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByRole('combobox'), 'Sanna Heikkinen');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));

    expect(within(card(102)).getByText('Sanna Heikkinen')).toBeInTheDocument();
    expect(hoursOf('Sanna Heikkinen')).toHaveTextContent(/0 h\s*→\s*2\.5 h/);
    expect(hoursOf('Mikko Virtanen')).toHaveTextContent(/5 h\s*→\s*0 h/);

    await userEvent.click(card(101));
    await userEvent.selectOptions(within(screen.getByRole('dialog')).getByRole('combobox'), 'Leave open');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));

    expect(within(card(101)).getByText('Unfilled')).toBeInTheDocument();
    expect(screen.getByText('Planning 1 shift')).toBeInTheDocument();
  });

  it('approves exactly the chosen people, then links to the calendar', async () => {
    const fake = setup();
    await plan();
    await userEvent.click(card(102));
    await userEvent.selectOptions(within(screen.getByRole('dialog')).getByRole('combobox'), 'Sanna Heikkinen');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));

    await userEvent.click(screen.getByRole('button', { name: 'Approve shifts' }));

    await waitFor(() =>
      expect(sentBodies(fake, 'POST', '/api/autofill/apply')).toEqual([
        {
          assignments: [
            { shiftId: 101, employeeId: 2 },
            { shiftId: 102, employeeId: 4 },
          ],
        },
      ]),
    );
    expect(await screen.findByText(/Planned/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open in the calendar/ })).toHaveAttribute(
      'href',
      '/?view=location&range=week&date=2026-12-14',
    );
  });

  it('shows why an approval was refused', async () => {
    setup({
      'POST /api/autofill/apply': {
        status: 409,
        body: {
          error: {
            code: 'AUTOFILL_CONFLICT',
            message: 'Some places could not be filled',
            details: [{ shiftId: 102, employeeId: 3, reasons: ['Would exceed weekly hours'] }],
          },
        },
      },
    });
    await plan();
    await userEvent.click(screen.getByRole('button', { name: 'Approve shifts' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Some places could not be filled');
    expect(alert).toHaveTextContent('Mikko Virtanen: Would exceed weekly hours');
  });

  it('discards the draft without saving anything', async () => {
    const fake = setup();
    await plan();
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(screen.queryByRole('table', { name: 'Hours' })).not.toBeInTheDocument();
    expect(sentBodies(fake, 'POST', '/api/autofill/apply')).toEqual([]);
  });

  it('goes back to the list when the period could not be planned, and asks for the list again', async () => {
    const fake = setup({
      'POST /api/planner/preview': {
        status: 409,
        body: { error: { code: 'PERIOD_NOT_EMPTY', message: 'Someone is already planned in this period' } },
      },
    });
    await userEvent.click(await screen.findByRole('radio', { name: /Week 51/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Plan automatically' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Someone is already planned in this period');
    await waitFor(() =>
      expect(fake.mock.calls.filter(([u]) => String(u) === '/api/planner/periods').length).toBeGreaterThan(1),
    );
    // Back is under the message, not in the bar on top.
    const bar = screen.getByRole('heading', { level: 2, name: /Week 51/ }).parentElement!;
    expect(within(bar).queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    expect(
      screen.getByRole('alert').compareDocumentPosition(screen.getByRole('button', { name: 'Back' })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(screen.getByRole('button', { name: 'Plan automatically' })).toBeDisabled();
  });

  it('heads each week of a month plan with its number', async () => {
    setup({
      'GET /api/schedule': {
        body: { from: JANUARY.from, to: JANUARY.to, shifts: [makeShift(201, 1, '2027-01-01')], absences: [], travelWarnings: [] },
      },
      'POST /api/planner/preview': { body: { previousHours: [], places: [] } },
    });
    await userEvent.click(await screen.findByRole('radio', { name: 'Month' }));
    await userEvent.click(screen.getByRole('radio', { name: 'January 2027' }));
    await userEvent.click(screen.getByRole('button', { name: 'Plan automatically' }));
    await screen.findByRole('table', { name: 'Hours' });

    // 1–3 January are in week 53 of 2026; 25–31 January in week 4.
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Week 53 · 1 – 3 Jan',
      'Week 1 · 4 – 10 Jan',
      'Week 2 · 11 – 17 Jan',
      'Week 3 · 18 – 24 Jan',
      'Week 4 · 25 – 31 Jan',
    ]);
  });

  it('has no week headings in a week plan', async () => {
    setup();
    await plan();
    expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([]);
  });

  it('shows a spinner while planning, with Back under it', async () => {
    const fake = setup();
    const answer = fake.getMockImplementation()!;
    // The plan never arrives.
    fake.mockImplementation((input, init) =>
      String(input) === '/api/planner/preview' ? new Promise<Response>(() => {}) : answer(input, init),
    );
    await userEvent.click(await screen.findByRole('radio', { name: /Week 51/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Plan automatically' }));

    const spinner = await screen.findByRole('status', { name: 'Planning' });
    expect(screen.queryByText('Planning…')).not.toBeInTheDocument();
    expect(
      spinner.compareDocumentPosition(screen.getByRole('button', { name: 'Back' })) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('button', { name: 'Plan automatically' })).toBeInTheDocument();
  });

  it('shows a spinner while the empty periods load', async () => {
    const fake = mockFetch({});
    stall(fake, '/api/planner/periods');
    renderWithProviders(<PlannerPage me={manager} />);
    expect(await screen.findByRole('status', { name: 'Finding empty periods' })).toBeInTheDocument();
  });
});
