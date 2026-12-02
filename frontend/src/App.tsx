import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import type { UserDto } from '@shared/dto';
import { ApiError } from './api/client';
import { useMe } from './api/hooks';
import { AppShell } from './components/AppShell';
import { Spinner } from './components/Spinner';
import { CalendarPage } from './pages/CalendarPage';
import { LoginPage } from './pages/LoginPage';
import { PlannerPage } from './pages/PlannerPage';

/** A page for a logged-in user only. */
function Signed({ page }: { page(me: UserDto): ReactNode }) {
  const me = useMe();
  // Checked first, so that a session that expires later also leads to the login page.
  if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/login" replace />;
  if (me.data) {
    return (
      <AppShell me={me.data}>
        {page(me.data)}
      </AppShell>
    );
  }
  if (me.error) {
    return (
      <p role="alert" className="error">
        Could not reach the server. Reload the page to try again.
      </p>
    );
  }
  return (
    <div className="page-spinner">
      <Spinner label="Loading" />
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<Signed page={(me) => <CalendarPage me={me} />} />} />
      <Route
        path="/planner"
        element={
          <Signed page={(me) => (me.role === 'manager' ? <PlannerPage me={me} /> : <Navigate to="/" replace />)} />
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
