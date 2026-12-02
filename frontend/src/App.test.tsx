import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { employees, locations, manager, sanna } from './test/fixtures';
import { mockFetch, renderWithProviders } from './test/utils';

const server = (me: typeof manager) => ({
  'GET /api/auth/me': { body: me },
  'GET /api/planner/periods': { body: { weeks: [], months: [], nextWeekEmpty: null } },
  'GET /api/schedule': { body: { from: '', to: '', shifts: [], absences: [], travelWarnings: [] } },
  'GET /api/locations': { body: locations },
  'GET /api/employees': { body: employees },
});

describe('the /planner address', () => {
  it('opens the shift planner for the manager', async () => {
    mockFetch(server(manager));
    renderWithProviders(<App />, { url: '/planner' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Shift planner' })).toBeInTheDocument();
  });

  it('leads an employee to the calendar instead', async () => {
    mockFetch(server(sanna));
    renderWithProviders(<App />, { url: '/planner' });
    expect(await screen.findByRole('complementary', { name: 'Sidebar' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Shift planner' })).not.toBeInTheDocument();
  });
});
