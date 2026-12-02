import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ShiftDto } from '@shared/dto';
import { makeShift, manager, sanna } from '../test/fixtures';
import { mockFetch, renderWithProviders, sentBodies } from '../test/utils';
import { AppShell } from './AppShell';

function Address() {
  return <p data-testid="address">{useLocation().search}</p>;
}

const renderShell = (me = manager, url = '/') =>
  renderWithProviders(
    <Routes>
      <Route
        path="/"
        element={
          <AppShell me={me}>
            <Address />
          </AppShell>
        }
      />
      <Route path="/login" element={<p>login page</p>} />
    </Routes>,
    { url },
  );

const sidebar = () => screen.getByRole('complementary', { name: 'Sidebar' });
const viewButton = (name: string) => within(sidebar()).getByRole('button', { name });

/** The server's answer to any schedule request. */
const scheduleOf = (...shifts: ShiftDto[]) => ({
  'GET /api/schedule': { body: { from: '', to: '', shifts, absences: [] } },
});

describe('AppShell sidebar', () => {
  beforeEach(() => {
    mockFetch(scheduleOf());
  });

  it('has the Location and Employee views under a Views title', () => {
    renderShell();
    expect(within(sidebar()).getByRole('heading', { name: 'Views' })).toBeInTheDocument();
    const views = within(sidebar()).getByRole('navigation', { name: 'Views' });
    expect(within(views).getAllByRole('button').map((b) => b.textContent)).toEqual(['Location', 'Employee']);
  });

  it('puts the views first and the user last, as a button with their initials', () => {
    renderShell();
    const [top, bottom] = [sidebar().firstElementChild!, sidebar().lastElementChild!];
    expect(top).toHaveTextContent(/^ViewsLocationEmployee$/);
    const user = within(bottom as HTMLElement).getByRole('button', { name: 'Tiina Lehtonen (manager)' });
    expect(user).toHaveAttribute('aria-expanded', 'false');
    expect(user).toHaveTextContent(/^TLTiina Lehtonen/);
    // Log out waits in the menu.
    expect(screen.queryByRole('menuitem', { name: 'Log out' })).not.toBeInTheDocument();
  });

  it('opens and closes the user menu', async () => {
    renderShell();
    const user = within(sidebar()).getByRole('button', { name: 'Tiina Lehtonen (manager)' });
    await userEvent.click(user);
    expect(user).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu')).toBeInTheDocument();

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await userEvent.click(user);
    await userEvent.click(screen.getByRole('heading', { name: 'Views' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('no longer shows the user or Log out in the top bar', () => {
    renderShell();
    const topBar = screen.getByRole('banner');
    expect(topBar).toHaveTextContent('Cleaning Scheduler');
    expect(topBar).not.toHaveTextContent('Tiina');
    expect(within(topBar).queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    ['the manager', manager, 'Location'],
    ['an employee', sanna, 'Employee'],
  ])('marks the current view, which starts as expected for %s', (_label, me, current) => {
    renderShell(me);
    expect(viewButton(current)).toHaveAttribute('aria-pressed', 'true');
  });

  it('changes the view in the address, keeping the date and range but not the focus', async () => {
    renderShell(manager, '/?date=2026-12-01&range=month&focus=2');
    await userEvent.click(viewButton('Employee'));

    expect(viewButton('Employee')).toHaveAttribute('aria-pressed', 'true');
    expect(viewButton('Location')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('address')).toHaveTextContent(
      '?view=employee&range=month&date=2026-12-01&focus=all',
    );
  });

  it.each([
    ['the manager', manager, 'Location'],
    ['an employee', sanna, 'Employee'],
  ])('shows %s the usual view for an old link to the removed Open shifts view', (_label, me, current) => {
    renderShell(me, '/?view=open');
    expect(viewButton(current)).toHaveAttribute('aria-pressed', 'true');
  });

  it('logs out and goes to the login page', async () => {
    const fake = mockFetch({ 'POST /api/auth/logout': { status: 204 } });
    renderShell();
    await userEvent.click(within(sidebar()).getByRole('button', { name: 'Tiina Lehtonen (manager)' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Log out' }));

    expect(await screen.findByText('login page')).toBeInTheDocument();
    await waitFor(() => expect(sentBodies(fake, 'POST', '/api/auth/logout')).toHaveLength(1));
  });
});

describe('the warning on the Location button', () => {
  const filled = makeShift(1, 1, '2026-12-01', [2]);
  const unfilled = makeShift(2, 1, '2026-12-02');
  const partial = makeShift(3, 1, '2026-12-02', [2], { requiredStaff: 2 });

  const sign = () => viewButton('Location').querySelector('svg');

  /** Renders, then waits for the schedule, so that "no sign" is not just "not loaded yet". */
  async function renderWith(shifts: ShiftDto[], url = '/?date=2026-12-01', me = manager) {
    const fake = mockFetch(scheduleOf(...shifts));
    renderShell(me, url);
    await waitFor(() => expect(fake).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    return fake;
  }

  it.each([
    ['an unfilled shift', unfilled],
    ['a half-filled shift', partial],
  ])('appears when there is %s', async (_label, shift) => {
    await renderWith([filled, shift]);
    expect(sign()).toBeInTheDocument();
    expect(sign()).toHaveAttribute('aria-hidden', 'true');
    // The button keeps its name; the warning is read out as its description.
    expect(viewButton('Location')).toHaveAccessibleDescription('There are open shifts');
  });

  it('is absent when every shift is filled', async () => {
    await renderWith([filled]);
    expect(sign()).not.toBeInTheDocument();
    expect(viewButton('Location')).toHaveAccessibleDescription('');
  });

  it('is shown to employees too, and only on the Location button', async () => {
    await renderWith([unfilled], '/?date=2026-12-01', sanna);
    expect(sign()).toBeInTheDocument();
    expect(sidebar().querySelectorAll('svg')).toHaveLength(1);
  });

  it('looks at the week being viewed', async () => {
    const fake = await renderWith([], '/?date=2026-12-09&view=employee');
    expect(String(fake.mock.calls[0]![0])).toBe('/api/schedule?from=2026-12-07&to=2026-12-13');
  });

  it("in the month range, ignores the neighbouring months' greyed days", async () => {
    await renderWith([makeShift(4, 1, '2026-11-30')], '/?date=2026-12-15&range=month');
    expect(sign()).not.toBeInTheDocument();
  });

  it('in the month range, counts a shift anywhere in the month', async () => {
    await renderWith([makeShift(5, 1, '2026-12-31')], '/?date=2026-12-15&range=month');
    expect(sign()).toBeInTheDocument();
  });
});
