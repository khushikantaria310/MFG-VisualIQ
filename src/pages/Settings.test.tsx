import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '@/App';
import { aboutFixture } from '@/test/systemFixture';
import SettingsPage from './SettingsPage';

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('renders POC mode, provider state, data location, version, stack, limitations and no-machine-control disclaimer', async () => {
  const fetchMock = vi.fn(async () => response(aboutFixture()));
  vi.stubGlobal('fetch', fetchMock);
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );

  expect(screen.getByRole('status')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Settings/About' })).toBeInTheDocument();
  expect(await screen.findByRole('note', { name: 'POC mode notice' })).toHaveTextContent(
    'POC mode — this workspace is a proof of concept',
  );
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/settings/about',
    expect.objectContaining({ credentials: 'include' }),
  );
  expect(screen.getAllByText('POC mode').length).toBeGreaterThan(0);

  const noControl = screen.getByRole('region', { name: 'No machine control' });
  expect(within(noControl).getByText('No machine control')).toBeInTheDocument();
  expect(within(noControl).getByText('Not supported')).toBeInTheDocument();
  expect(within(noControl).getByText(/cannot start, stop, or command machines/i)).toBeInTheDocument();

  const application = screen.getByRole('region', { name: 'Application and version' });
  expect(within(application).getByText('MFG VisualIQ')).toBeInTheDocument();
  expect(within(application).getByText('1.0.0')).toBeInTheDocument();
  expect(within(application).getByText('Enabled')).toBeInTheDocument();
  expect(within(application).getByText('Local proof-of-concept')).toBeInTheDocument();

  const provider = screen.getByRole('region', { name: 'Provider state' });
  expect(within(provider).getByText('Local demo AI mode')).toBeInTheDocument();
  expect(within(provider).getAllByText('Not configured')).toHaveLength(2);
  expect(within(provider).getByText(/live connectivity is not assumed or claimed/i)).toBeInTheDocument();

  const dataLocation = screen.getByRole('region', { name: 'Data location' });
  expect(within(dataLocation).getByText('sqlite')).toBeInTheDocument();
  expect(within(dataLocation).getByText('sqlite_numpy')).toBeInTheDocument();
  expect(
    within(dataLocation).getByText(/outside the public frontend bundle/i),
  ).toBeInTheDocument();
  expect(within(dataLocation).getByText(/Server-generated filenames/i)).toBeInTheDocument();

  const stack = screen.getByRole('region', { name: 'Technology stack' });
  expect(within(stack).getAllByRole('listitem')).toHaveLength(4);
  expect(within(stack).getByText('FastAPI')).toBeInTheDocument();
  expect(within(stack).getByText('React + Vite + TypeScript')).toBeInTheDocument();

  const limitations = screen.getByRole('region', { name: 'POC limitations' });
  expect(within(limitations).getAllByRole('listitem')).toHaveLength(4);
  expect(within(limitations).getByText(/not hardened or certified/i)).toBeInTheDocument();
  expect(within(limitations).getByText(/does not generate engineering CAD/i)).toBeInTheDocument();
});

it('shows Azure provider configuration without claiming live verification', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      response(
        aboutFixture({
          provider_state: {
            mode: 'azure_configured',
            label: 'Azure OpenAI configured',
            detail:
              'Azure OpenAI configuration variables are present, but live connectivity is not verified in this POC.',
            azure_openai_configured: true,
            azure_ai_search_configured: true,
          },
        }),
      ),
    ),
  );
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );

  const provider = await screen.findByRole('region', { name: 'Provider state' });
  expect(within(provider).getByText('Azure OpenAI configured')).toBeInTheDocument();
  expect(within(provider).getAllByText('Configured')).toHaveLength(2);
  expect(within(provider).getByText(/live connectivity is not verified/i)).toBeInTheDocument();
  expect(within(provider).queryByText('Local demo AI mode')).toBeNull();
});

it('recovers from an initial error using Retry', async () => {
  let calls = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      calls += 1;
      return calls === 1 ? response({ code: 'error' }, 500) : response(aboutFixture());
    }),
  );
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The server could not complete this request.',
  );
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Local proof-of-concept')).toBeInTheDocument();
  expect(calls).toBe(2);
});

it.each([
  [401, 'unauthorized', 'Sign in'],
  [403, 'forbidden_plant', 'outside your assigned scope'],
  [422, 'validation_error', 'supplied values'],
] as const)('handles HTTP %i settings errors without leaking detail', async (status, code, message) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response({ code, message: 'private trace' }, status)),
  );
  render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.queryByText('private trace')).toBeNull();
  expect(screen.getByRole('heading', { level: 1, name: 'Settings/About' })).toBeInTheDocument();
});

it('renders the Settings/About module at /settings inside the app shell', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response(aboutFixture())));
  render(
    <MemoryRouter initialEntries={['/settings']}>
      <AppRoutes />
    </MemoryRouter>,
  );

  expect(await screen.findByRole('heading', { level: 1, name: 'Settings/About' })).toBeInTheDocument();
  expect(screen.queryByText('Shell only')).toBeNull();
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
  const active = within(nav)
    .getAllByRole('link')
    .filter((link) => link.getAttribute('aria-current') === 'page');
  expect(active).toHaveLength(1);
  expect(active[0]).toHaveTextContent('Settings/About');
});
