import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { manager, sanna } from '../test/fixtures';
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

describe('AppShell sidebar', () => {
  it('has the three views under a Views title', () => {
    renderShell();
    expect(within(sidebar()).getByRole('heading', { name: 'Views' })).toBeInTheDocument();
    const views = within(sidebar()).getByRole('navigation', { name: 'Views' });
    expect(within(views).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Location',
      'Employee',
      'Open shifts',
    ]);
  });

  it('puts the views first and the user name and Log out last', () => {
    renderShell();
    const [top, bottom] = [sidebar().firstElementChild!, sidebar().lastElementChild!];
    expect(top).toHaveTextContent(/^ViewsLocationEmployeeOpen shifts$/);
    expect(bottom).toHaveTextContent('Tiina Lehtonen (manager)');
    expect(within(bottom as HTMLElement).getByRole('button', { name: 'Log out' })).toBeInTheDocument();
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
    ['the manager', manager],
    ['an employee', sanna],
  ])('lets %s open the Open shifts view, and keeps it from the address', async (_label, me) => {
    renderShell(me);
    await userEvent.click(viewButton('Open shifts'));
    expect(viewButton('Open shifts')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('address')).toHaveTextContent('view=open');
  });

  it('logs out and goes to the login page', async () => {
    const fake = mockFetch({ 'POST /api/auth/logout': { status: 204 } });
    renderShell();
    await userEvent.click(within(sidebar()).getByRole('button', { name: 'Log out' }));

    expect(await screen.findByText('login page')).toBeInTheDocument();
    await waitFor(() => expect(sentBodies(fake, 'POST', '/api/auth/logout')).toHaveLength(1));
  });
});
