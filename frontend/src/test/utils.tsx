import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';

/** Renders with the providers the app has, and without retries so failures show at once. */
export function renderWithProviders(ui: ReactElement, { url = '/' } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

interface Reply {
  status?: number;
  body?: unknown;
}

/**
 * Replaces fetch with a fake. Routes are keyed "METHOD /path"; a query string is ignored when
 * matching. An unexpected request fails with 599, so a test cannot pass by accident.
 */
export function mockFetch(routes: Record<string, Reply | ((url: string) => Reply)>) {
  const fake = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
    const route = routes[key];
    const reply: Reply =
      typeof route === 'function'
        ? route(url)
        : (route ?? { status: 599, body: { error: { code: 'UNMOCKED', message: `Unmocked ${key}` } } });
    const status = reply.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(reply.body ?? {}), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fake);
  return fake;
}

/** Makes requests to one path never answer, to see what shows while waiting. */
export function stall(fake: ReturnType<typeof mockFetch>, path: string) {
  const answer = fake.getMockImplementation()!;
  fake.mockImplementation((input, init) =>
    String(input).split('?')[0] === path ? new Promise<Response>(() => {}) : answer(input, init),
  );
}

/** The JSON bodies sent to one method and path. */
export function sentBodies(fake: ReturnType<typeof mockFetch>, method: string, path: string): unknown[] {
  return fake.mock.calls
    .filter(([url, init]) => String(url) === path && (init?.method ?? 'GET') === method)
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined));
}
