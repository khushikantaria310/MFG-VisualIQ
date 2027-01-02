import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '@/App';
import type { CurrentUser } from '@/api/auth';
import { adminUser, approverUser } from '@/test/maintenanceFixture';
import { dashboardFixture } from '@/test/dashboardFixture';
import { managerUser, technicianUser } from '@/test/studioFixture';

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setupFetch(me: CurrentUser) {
  let dashboardCalls = 0;
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.endsWith('/auth/me')) return response(me);
    if (url === '/api/v1/dashboard') {
      dashboardCalls += 1;
      return response(dashboardFixture());
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    fetchMock,
    dashboardCalls: () => dashboardCalls,
  };
}

function renderAt(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

class LiveSocket {
  static instances: LiveSocket[] = [];

  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  close = vi.fn();

  constructor(url: string) {
    this.url = url;
    LiveSocket.instances.push(this);
  }
}

afterEach(() => {
  LiveSocket.instances = [];
  vi.unstubAllGlobals();
});

it.each([
  [technicianUser, 'Technician workspace', 'Open Maintenance Center', '/maintenance', 'Technician · Plant #1'],
  [
    approverUser,
    'Approver workspace',
    'Open pending approvals',
    '/maintenance?status=PENDING_APPROVAL',
    'Approver · Plant #1',
  ],
  [managerUser, 'Plant operations workspace', 'Open Asset Explorer', '/assets', 'Plant Admin · Plant #1'],
  [adminUser, 'Organization admin workspace', 'Open Asset Explorer', '/assets', 'Admin · Organization-wide'],
] as const)(
  'shows role-aware landing guidance and navigation for $full_name',
  async (me, title, cta, href, scopeLabel) => {
    setupFetch(me);
    renderAt('/');

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Overview' },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();

    const landing = await screen.findByRole('region', {
      name: 'Role workspace landing',
    });
    expect(
      within(landing).getByRole('heading', { level: 2, name: title }),
    ).toBeInTheDocument();
    expect(within(landing).getByRole('link', { name: cta })).toHaveAttribute(
      'href',
      href,
    );
    expect(
      within(landing).getByText(new RegExp(`${me.full_name} · .*scope`)),
    ).toBeInTheDocument();

    const summary = screen.getByRole('region', {
      name: 'Role workspace summary',
    });
    expect(within(summary).getByRole('link', { name: cta })).toHaveAttribute(
      'href',
      href,
    );
    expect(within(summary).getByText(me.full_name)).toBeInTheDocument();
    expect(within(summary).getByText(scopeLabel)).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
    expect(within(nav).getByRole('link', { name: 'Maintenance Center' })).toHaveAttribute(
      'href',
      '/maintenance',
    );
  },
);

it('wires the authenticated live demo stream into the shell with status, retry, latest event, and refresh', async () => {
  const { dashboardCalls } = setupFetch(managerUser);
  vi.stubGlobal('WebSocket', LiveSocket);
  renderAt('/');

  expect(
    await screen.findByRole(
      'heading',
      { level: 1, name: 'Overview' },
      { timeout: 5000 },
    ),
  ).toBeInTheDocument();
  await waitFor(() => expect(LiveSocket.instances).toHaveLength(1));

  const socket = LiveSocket.instances[0];
  expect(socket.url).toMatch(/\/api\/v1\/ws\/live$/);
  const status = screen.getByRole('status', {
    name: 'Demo event stream status',
  });
  expect(status).toHaveTextContent('Demo event stream: Connecting');

  act(() => socket.onopen?.());
  expect(status).toHaveTextContent(
    'Demo event stream: Connected — demo events only',
  );
  expect(screen.getByText('Demo events only')).toBeInTheDocument();

  act(() =>
    socket.onmessage?.({
      data: JSON.stringify({
        type: 'work_order_updated',
        payload: {
          id: 7,
          asset_id: 3,
          title: 'Check seal',
          status: 'IN_PROGRESS',
        },
      }),
    }),
  );

  const eventLink = await screen.findByRole('link', {
    name: /Work order #7 updated · Check seal · IN_PROGRESS/,
  });
  expect(eventLink).toHaveAttribute('href', '/maintenance?order=7');
  expect(screen.getByText(/Latest demo event:/)).toBeInTheDocument();
  await waitFor(() => expect(dashboardCalls()).toBe(2));

  act(() => socket.onclose?.({ code: 1006 }));
  expect(status).toHaveTextContent('Demo event stream: Reconnecting');
  fireEvent.click(screen.getByRole('button', { name: 'Retry demo stream' }));
  await waitFor(() => expect(LiveSocket.instances).toHaveLength(2));

  const retried = LiveSocket.instances[1];
  expect(retried.url).toMatch(/\/api\/v1\/ws\/live$/);
  act(() => retried.onopen?.());
  expect(status).toHaveTextContent(
    'Demo event stream: Connected — demo events only',
  );

  act(() => retried.onclose?.({ code: 4401 }));
  expect(status).toHaveTextContent('Demo event stream: Sign in required');
  expect(
    screen.getByRole('button', { name: 'Retry demo stream' }),
  ).toBeInTheDocument();
});
