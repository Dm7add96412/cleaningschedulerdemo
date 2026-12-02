import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { mockFetch, renderWithProviders, sentBodies } from '../test/utils';
import { LoginPage } from './LoginPage';

const renderLogin = () =>
  renderWithProviders(
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<p>calendar</p>} />
    </Routes>,
    { url: '/login' },
  );

describe('LoginPage', () => {
  // Accounts live in the database, so the page names none of them.
  it('lists no accounts and fills in nothing', () => {
    renderLogin();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/@cleaning\.demo|Employee123/);
    expect(screen.getByLabelText('Email')).toHaveValue('');
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });

  it('logs in and moves to the calendar', async () => {
    const fake = mockFetch({ 'POST /api/auth/login': { body: { id: 2, role: 'employee' } } });
    renderLogin();
    await userEvent.type(screen.getByLabelText('Email'), 'anna@cleaning.demo');
    await userEvent.type(screen.getByLabelText('Password'), 'Employee123!');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('calendar')).toBeInTheDocument();
    expect(sentBodies(fake, 'POST', '/api/auth/login')).toEqual([
      { email: 'anna@cleaning.demo', password: 'Employee123!' },
    ]);
    expect(fake.mock.calls[0]![1]).toMatchObject({ credentials: 'same-origin' });
  });

  it("shows the server's message when the login fails", async () => {
    mockFetch({
      'POST /api/auth/login': {
        status: 401,
        body: { error: { code: 'INVALID_CREDENTIALS', message: 'Wrong email or password' } },
      },
    });
    renderLogin();
    await userEvent.type(screen.getByLabelText('Email'), 'anna@cleaning.demo');
    await userEvent.type(screen.getByLabelText('Password'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Wrong email or password'));
    expect(screen.queryByText('calendar')).not.toBeInTheDocument();
  });
});
