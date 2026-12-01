import { Navigate, Route, Routes } from 'react-router-dom';
import { ApiError } from './api/client';
import { useMe } from './api/hooks';
import { AppShell } from './components/AppShell';
import { CalendarPage } from './pages/CalendarPage';
import { LoginPage } from './pages/LoginPage';

/** The calendar, for a logged-in user only. */
function Home() {
  const me = useMe();
  // Checked first, so that a session that expires later also leads to the login page.
  if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/login" replace />;
  if (me.data) {
    return (
      <AppShell me={me.data}>
        <CalendarPage me={me.data} />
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
  return <p>Loading…</p>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<Home />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
