import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '@/App';
import type { IntegrationCheck } from '@/api/integrations';
import { integrationsFixture } from '@/test/systemFixture';
import IntegrationsPage from './IntegrationsPage';

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface SetupOptions {
  data?: ReturnType<typeof integrationsFixture>;
  status?: number;
  code?: string;
  onTest?: (integrationId: string) => Response;
}

function setupFetch({
  data = integrationsFixture(),
  status = 200,
  code = 'error',
  onTest,
}: SetupOptions = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.endsWith('/integrations') && method === 'GET') {
      return status === 200 ? response(data) : response({ code, message: 'private trace' }, status);
    }
    const match = /\/integrations\/([^/]+)\/test$/.exec(url);
    if (match && method === 'POST') {
      if (onTest) return onTest(match[1]);
      throw new Error('No onTest handler');
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function checkResult(overrides: Partial<IntegrationCheck>): IntegrationCheck {
  return {
    id: 'erp_bom',
    name: 'ERP / BOM',
    status: 'mock_connected',
    ok: true,
    simulated: true,
    check_mode: 'mock',
    message: 'Mock check passed for ERP / BOM. No external system was contacted.',
    checked_at: '2027-01-01T10:31:00+00:00',
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('renders honest mock, configured and not-configured integration cards', async () => {
  const fetchMock = setupFetch();
  render(
    <MemoryRouter>
      <IntegrationsPage />
    </MemoryRouter>,
  );

  expect(screen.getByRole('status')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Integrations' })).toBeInTheDocument();
  expect(
    screen.getByRole('note', { name: 'Integration honesty notice' }),
  ).toHaveTextContent('Mock connected means a local adapter only');

  const erp = await screen.findByRole('region', { name: 'ERP / BOM' });
  expect(within(erp).getByText('Mock connected')).toBeInTheDocument();
  expect(within(erp).getByText('Mock adapter')).toBeInTheDocument();
  expect(within(erp).getByText('No external writes')).toBeInTheDocument();
  expect(within(erp).getByText(/no external ERP\/BOM system is contacted/i)).toBeInTheDocument();

  const cmms = screen.getByRole('region', { name: 'CMMS' });
  expect(within(cmms).getByText('Mock connected')).toBeInTheDocument();

  const openai = screen.getByRole('region', { name: 'Azure OpenAI' });
  expect(within(openai).getByText('Not configured')).toBeInTheDocument();
  expect(within(openai).getByText('Local demo AI mode')).toBeInTheDocument();
  expect(within(openai).getByText(/AZURE_OPENAI_ENDPOINT/)).toBeInTheDocument();

  const search = screen.getByRole('region', { name: 'Azure AI Search' });
  expect(within(search).getByText('Not configured')).toBeInTheDocument();
  expect(within(search).getByText('Local retrieval')).toBeInTheDocument();

  const storage = screen.getByRole('region', { name: 'Local storage' });
  expect(within(storage).getByText('Configured')).toBeInTheDocument();
  expect(within(storage).getAllByText('Local storage')).toHaveLength(2);
  expect(within(storage).getByText(/outside the public frontend directory/i)).toBeInTheDocument();

  expect(screen.getAllByRole('region')).toHaveLength(5);
  expect(screen.getAllByText('Mock connected')).toHaveLength(2);
  expect(screen.getAllByText('Not configured')).toHaveLength(2);
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/integrations',
    expect.objectContaining({ credentials: 'include' }),
  );
});

it('runs mock, local storage and configuration checks with honest results', async () => {
  const fetchMock = setupFetch({
    onTest: (integrationId) => {
      if (integrationId === 'erp_bom') return response(checkResult({}));
      if (integrationId === 'local_storage') {
        return response(
          checkResult({
            id: 'local_storage',
            name: 'Local storage',
            status: 'configured',
            simulated: false,
            check_mode: 'local',
            message: 'Local storage write/read probe succeeded; probe file removed.',
          }),
        );
      }
      return response(
        checkResult({
          id: 'azure_openai',
          name: 'Azure OpenAI',
          status: 'not_configured',
          ok: false,
          simulated: false,
          check_mode: 'configuration',
          message:
            'Not configured. Set AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, AZURE_OPENAI_API_VERSION, and AZURE_OPENAI_DEPLOYMENT before checking Azure OpenAI.',
        }),
      );
    },
  });
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <IntegrationsPage />
    </MemoryRouter>,
  );
  await screen.findByRole('region', { name: 'ERP / BOM' });

  const erp = screen.getByRole('region', { name: 'ERP / BOM' });
  await user.click(within(erp).getByRole('button', { name: 'Test mock adapter for ERP / BOM' }));
  const mockResult = await within(erp).findByRole('status');
  expect(mockResult).toHaveTextContent(
    'Mock check passed for ERP / BOM. No external system was contacted.',
  );
  expect(within(mockResult).getByText('Simulated mock check')).toBeInTheDocument();
  expect(within(mockResult).getByText('Simulated')).toBeInTheDocument();
  expect(within(mockResult).getByText('Check passed')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/integrations/erp_bom/test',
    expect.objectContaining({ method: 'POST', credentials: 'include' }),
  );

  const storage = screen.getByRole('region', { name: 'Local storage' });
  await user.click(
    within(storage).getByRole('button', { name: 'Test local storage for Local storage' }),
  );
  const storageResult = await within(storage).findByRole('status');
  expect(storageResult).toHaveTextContent('Local storage write/read probe succeeded');
  expect(within(storageResult).getByText('Local storage probe')).toBeInTheDocument();
  expect(within(storageResult).queryByText('Simulated')).toBeNull();

  const openai = screen.getByRole('region', { name: 'Azure OpenAI' });
  await user.click(
    within(openai).getByRole('button', { name: 'Check configuration for Azure OpenAI' }),
  );
  const configResult = await within(openai).findByRole('alert');
  expect(configResult).toHaveTextContent('Not configured. Set AZURE_OPENAI_ENDPOINT');
  expect(within(configResult).getByText('Needs configuration')).toBeInTheDocument();
  expect(within(configResult).getByText('Configuration check')).toBeInTheDocument();
  expect(within(configResult).queryByText('Simulated')).toBeNull();
  expect(within(openai).getByText('Not configured')).toBeInTheDocument();
});

it('shows safe errors when an integration check fails and still allows another check', async () => {
  setupFetch({
    onTest: () => response({ code: 'not_found', message: 'private trace' }, 404),
  });
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <IntegrationsPage />
    </MemoryRouter>,
  );
  const storage = await screen.findByRole('region', { name: 'Local storage' });
  const button = within(storage).getByRole('button', {
    name: 'Test local storage for Local storage',
  });
  await user.click(button);

  expect(await within(storage).findByRole('alert')).toHaveTextContent('Resource not found.');
  expect(screen.queryByText('private trace')).toBeNull();
  expect(button).toBeEnabled();
});

it('shows loading, empty and explicit error states for integration status', async () => {
  setupFetch({ data: integrationsFixture({ items: [] }) });
  const { unmount } = render(
    <MemoryRouter>
      <IntegrationsPage />
    </MemoryRouter>,
  );
  expect(await screen.findByText('No integrations reported.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Integrations' })).toBeInTheDocument();
  unmount();

  setupFetch({ status: 401, code: 'unauthorized' });
  render(
    <MemoryRouter>
      <IntegrationsPage />
    </MemoryRouter>,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign in');
  expect(screen.queryByText('private trace')).toBeNull();
});

it.each([
  [403, 'forbidden_plant', 'outside your assigned scope'],
  [422, 'validation_error', 'supplied values'],
] as const)('handles HTTP %i integration errors without leaking detail', async (status, code, message) => {
  setupFetch({ status, code });
  render(
    <MemoryRouter>
      <IntegrationsPage />
    </MemoryRouter>,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.queryByText('private trace')).toBeNull();
});

it('renders the Integrations module at /integrations inside the app shell', async () => {
  setupFetch();
  render(
    <MemoryRouter initialEntries={['/integrations']}>
      <AppRoutes />
    </MemoryRouter>,
  );

  expect(await screen.findByRole('heading', { level: 1, name: 'Integrations' })).toBeInTheDocument();
  expect(screen.queryByText('Shell only')).toBeNull();
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
  const active = within(nav)
    .getAllByRole('link')
    .filter((link) => link.getAttribute('aria-current') === 'page');
  expect(active).toHaveLength(1);
  expect(active[0]).toHaveTextContent('Integrations');
});
