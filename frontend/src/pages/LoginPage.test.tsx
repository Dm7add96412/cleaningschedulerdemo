import { screen, waitFor, within } from '@testing-library/react';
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

const demoList = () => screen.getByRole('list', { name: 'Demo accounts' });

describe('LoginPage', () => {
  it('lists the 8 employee demo accounts and never the manager', () => {
    renderLogin();
    expect(within(demoList()).getAllByRole('listitem')).toHaveLength(8);
    expect(document.body.textContent).not.toContain('manager@');
  });

  it('fills both fields when a demo account is clicked', async () => {
    renderLogin();
    await userEvent.click(within(demoList()).getByRole('button', { name: /^Anna Korhonen/ }));
    expect(screen.getByLabelText('Email')).toHaveValue('anna@cleaning.demo');
    expect(screen.getByLabelText('Password')).toHaveValue('Employee123!');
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
