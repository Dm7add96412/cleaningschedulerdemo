import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ApiError } from './api/client';
import { App } from './App';
import './index.css';

/** When any request finds the session gone, asking who is logged in sends the user to the login. */
function handleError(error: unknown) {
  if (error instanceof ApiError && error.status === 401) {
    void queryClient.resetQueries({ queryKey: ['me'] });
  }
}

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    // The "me" query's own 401 must not reset itself, or it would loop.
    onError: (error, query) => {
      if (query.queryKey[0] !== 'me') handleError(error);
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      // A failed login is also a 401, and must stay on the form.
      if (mutation.options.mutationKey?.[0] !== 'login') handleError(error);
    },
  }),
  defaultOptions: {
    // A refused request will be refused again; only network failures are worth retrying.
    queries: { retry: (count, error) => !(error instanceof ApiError) && count < 2 },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
