import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '@/App';
import { dashboardFixture } from '@/test/dashboardFixture';
import OverviewPage from './OverviewPage';

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status });
}

function start(data = dashboardFixture()) {
  const fetch = vi.fn(async () => response(data));
  vi.stubGlobal('fetch', fetch);
  render(
    <MemoryRouter>
      <OverviewPage />
    </MemoryRouter>,
  );
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

it('renders seeded metrics, status breakdowns, activity, quick actions and demo notice from the dashboard API', async () => {
  const fetch = start();

  expect(screen.getByRole('status')).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Overview' }),
  ).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByTestId('kpi-assets')).toHaveTextContent('3'),
  );

  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/dashboard',
    expect.objectContaining({ credentials: 'include' }),
  );
  expect(
    within(screen.getByRole('note', { name: 'Dashboard demo notice' })).getByText(
      'Demo data — not live plant telemetry',
    ),
  ).toBeInTheDocument();
  expect(screen.getByText('Organization-wide')).toBeInTheDocument();

  for (const [key, value] of [
    ['assets', '3'],
    ['open_alerts', '3'],
    ['open_work_orders', '4'],
    ['pending_approvals', '2'],
    ['documents', '4'],
    ['active_rules', '7'],
  ] as const) {
    expect(within(screen.getByTestId(`kpi-${key}`)).getByText(value)).toBeInTheDocument();
  }

  const assetStatus = screen.getByRole('region', { name: 'Asset status' });
  const assetRows = within(assetStatus).getAllByRole('listitem');
  expect(assetRows).toHaveLength(2);
  expect(assetRows[0]).toHaveTextContent('Active');
  expect(assetRows[0]).toHaveTextContent('3');
  expect(assetRows[1]).toHaveTextContent('Inactive');
  expect(assetRows[1]).toHaveTextContent('0');

  const workOrderStatus = screen.getByRole('region', {
    name: 'Work order status',
  });
  const orderRows = within(workOrderStatus).getAllByRole('listitem');
  expect(orderRows).toHaveLength(9);
  expect(orderRows[0]).toHaveTextContent('Draft');
  expect(orderRows[1]).toHaveTextContent('Pending approval');
  expect(orderRows[1]).toHaveTextContent('2');
  expect(orderRows[7]).toHaveTextContent('Closed');
  expect(orderRows[7]).toHaveTextContent('4');

  const alertStatus = screen.getByRole('region', {
    name: 'Open alerts by tier',
  });
  const alertRows = within(alertStatus).getAllByRole('listitem');
  expect(alertRows).toHaveLength(3);
  expect(alertRows[0]).toHaveTextContent('Emergency · default 4 h');
  expect(alertRows[1]).toHaveTextContent('Warning · default auto-approval 24 h');
  expect(alertRows[2]).toHaveTextContent('Inspection alert');

  const activity = screen.getByRole('region', { name: 'Recent activity' });
  expect(within(activity).getByText('Work order — approved')).toBeInTheDocument();
  expect(within(activity).getByText(/Asha Rao/)).toBeInTheDocument();
  expect(within(activity).getByText('Asset — seeded')).toBeInTheDocument();
  expect(within(activity).getAllByRole('listitem')).toHaveLength(2);

  const setup = screen.getByRole('region', { name: 'Workspace setup' });
  expect(within(setup).getByText('Complete')).toBeInTheDocument();
  expect(within(setup).getAllByText('Ready')).toHaveLength(4);
  expect(within(setup).getByText(/4 active users/)).toBeInTheDocument();

  const actions = screen.getByRole('region', { name: 'Quick actions' });
  const assetsLink = within(actions).getByRole('link', { name: /Asset Explorer/ });
  expect(assetsLink).toHaveAttribute('href', '/assets');
  expect(assetsLink).not.toHaveTextContent('Module pending');
  const studioLink = within(actions).getByRole('link', { name: /Asset Studio/ });
  expect(studioLink).toHaveAttribute('href', '/studio');
  expect(studioLink).not.toHaveTextContent('Module pending');
  const knowledgeLink = within(actions).getByRole('link', {
    name: /Knowledge Hub/,
  });
  expect(knowledgeLink).toHaveAttribute('href', '/knowledge');
  expect(knowledgeLink).not.toHaveTextContent('Module pending');

  expect(
    screen.getByText('No Copilot or agent runs recorded in this scope yet.'),
  ).toBeInTheDocument();
});

it('renders zero states and pending setup for an empty plant scope', async () => {
  start(
    dashboardFixture({
      plant_id: 2,
      setup: {
        has_team: false,
        has_asset_types_ready: false,
        has_assets: false,
        has_rules: false,
        all_done: false,
      },
      counts: {
        users: 0,
        plants: 0,
        asset_types: 0,
        assets: 0,
        active_rules: 0,
        open_alerts: 0,
        open_work_orders: 0,
        pending_approvals: 0,
        documents: 0,
      },
      status_breakdown: {
        assets: { active: 0, inactive: 0 },
        work_orders: {
          DRAFT: 0,
          PENDING_APPROVAL: 0,
          OPEN: 0,
          AUTO_APPROVED: 0,
          IN_PROGRESS: 0,
          ON_HOLD: 0,
          SUBMITTED_QA: 0,
          CLOSED: 0,
          DISMISSED: 0,
        },
        alerts: {
          EMERGENCY_4H: 0,
          WARNING_24H_AUTO: 0,
          INSPECTION_ALERT: 0,
        },
      },
      recent_activity: [],
    }),
  );

  await waitFor(() =>
    expect(screen.getByTestId('kpi-assets')).toHaveTextContent('0'),
  );
  expect(screen.getByText('Plant #2')).toBeInTheDocument();
  for (const key of [
    'assets',
    'open_alerts',
    'open_work_orders',
    'pending_approvals',
    'documents',
    'active_rules',
  ]) {
    expect(
      within(screen.getByTestId(`kpi-${key}`)).getByText('0'),
    ).toBeInTheDocument();
  }

  for (const name of [
    'Asset status',
    'Work order status',
    'Open alerts by tier',
  ]) {
    expect(
      within(screen.getByRole('region', { name })).getByText(
        'No records in this scope yet.',
      ),
    ).toBeInTheDocument();
  }
  expect(
    within(screen.getByRole('region', { name: 'Asset status' }))
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toEqual(['Active0', 'Inactive0']);

  expect(
    within(screen.getByRole('region', { name: 'Recent activity' })).getByText(
      'No recent activity in this scope yet.',
    ),
  ).toBeInTheDocument();

  const setup = screen.getByRole('region', { name: 'Workspace setup' });
  expect(within(setup).getByText('In progress')).toBeInTheDocument();
  expect(within(setup).getAllByText('Pending')).toHaveLength(4);
  expect(within(setup).getByText(/0 active users/)).toBeInTheDocument();

  expect(
    within(screen.getByRole('region', { name: 'Quick actions' })).getAllByRole(
      'link',
    ),
  ).toHaveLength(3);
  expect(
    screen.getByText('No Copilot or agent runs recorded in this scope yet.'),
  ).toBeInTheDocument();
});

it.each([
  [401, 'forbidden_plant', 'Sign in'],
  [403, 'forbidden_plant', 'outside your assigned scope'],
  [422, 'validation_error', 'supplied values'],
] as const)(
  'handles HTTP %i (%s) explicitly without leaking server detail',
  async (status, code, message) => {
    vi.stubGlobal(
      'fetch',
      async () => response({ code, message: 'private trace' }, status),
    );
    render(
      <MemoryRouter>
        <OverviewPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText('private trace')).toBeNull();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Overview' }),
    ).toBeInTheDocument();
  },
);

it('recovers from offline and refreshes from the same scoped endpoint', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockImplementation(async () => response(dashboardFixture()));
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <OverviewPage />
    </MemoryRouter>,
  );

  expect(screen.getByRole('status')).toBeInTheDocument();
  expect(await screen.findByRole('alert')).toHaveTextContent('offline');
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() =>
    expect(screen.getByTestId('kpi-assets')).toHaveTextContent('3'),
  );

  await user.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  await waitFor(() =>
    expect(screen.getByTestId('kpi-assets')).toBeInTheDocument(),
  );
  expect(
    fetch.mock.calls.every(([path]) => path === '/api/v1/dashboard'),
  ).toBe(true);
});

it('renders recent runs when the API provides scoped records', async () => {
  start(
    dashboardFixture({
      recent_runs: [
        { id: 'run-1', title: 'Pump cavitation triage', status: 'completed' },
      ],
    }),
  );

  expect(
    await screen.findByText('Pump cavitation triage'),
  ).toBeInTheDocument();
  expect(screen.getByText('completed')).toBeInTheDocument();
  expect(
    screen.queryByText('No Copilot or agent runs recorded in this scope yet.'),
  ).toBeNull();
});

it('mounts Overview in the shell at / and preserves the active navigation link', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response(dashboardFixture())));
  render(
    <MemoryRouter initialEntries={['/']}>
      <AppRoutes />
    </MemoryRouter>,
  );

  expect(
    await screen.findByRole('heading', { level: 1, name: 'Overview' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(await screen.findByTestId('kpi-assets')).toBeInTheDocument();
  expect(
    screen.getAllByText('Demo data — not live plant telemetry').length,
  ).toBeGreaterThan(0);
});
