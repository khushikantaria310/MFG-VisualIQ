import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/App';
import type { MachineViewerProps } from '@/components/MachineViewer';
import AssetDetailPage from './AssetDetailPage';
import AssetsPage from './AssetsPage';

// Exercise parent coordination independently of the real WebGL browser run.
vi.mock('@/components/MachineViewer', () => ({
  MachineViewer: ({ selected, isolated, onSelect }: MachineViewerProps) =>
    <button onClick={() => onSelect?.('impeller')}>Pick mesh {selected} {isolated}</button>
}));

const asset = {
  id: 3, tag: 'NIS-01', name: 'Transfer pump', is_demo: true, plant_id: 2, plant_name: 'Main', plant_code: 'MAIN',
  model_key: 'nis_50_32_160', asset_type_id: 8, asset_type_name: 'Pump', status: 'active', rules: [], documents: [],
  machine_documents: [], plant_documents: [], metrics: [], serial_no: 'Unit-45'
};
const page = { items: [asset], total: 25, page: 1, page_size: 20 };
const casing = { id: 1, component_id: 'pumpVolute', label: 'Casing', parent_component_id: null };
const wheel = { id: 2, component_id: 'impeller', label: 'Impeller', parent_component_id: 'pumpVolute' };
const components = { tree: [{ ...casing, children: [{ ...wheel, children: [] }] }], items: [casing, wheel] };
function response(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status }); }
function api(path: string) {
  if (path.endsWith('/components')) return response(components);
  if (path.endsWith('/impeller')) return response({ ...wheel, function: 'Move fluid', rules: [], documents: [] });
  if (path.endsWith('/pumpVolute')) return response({ ...casing, function: 'Enclose', rules: [], documents: [] });
  if (path.endsWith('/3')) return response(asset);
  return response(path.includes('page_size=100') ? { ...page, total: 1 } : page);
}
function start(path = '/assets') {
  render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/assets" element={<AssetsPage />} />
    <Route path="/assets/:id" element={<AssetDetailPage />} />
  </Routes></MemoryRouter>);
  return userEvent.setup();
}
afterEach(() => vi.unstubAllGlobals());

it('mounts Asset Explorer in the shell and preserves its active link', async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => api(path)));
  render(<MemoryRouter initialEntries={['/assets']}><AppRoutes /></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Asset Explorer' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Asset Explorer' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByText('Demo data — not live plant telemetry')).toBeInTheDocument();
  expect(await screen.findByText('Transfer pump')).toBeInTheDocument();
});

it('debounces, filters only with scoped list data, pages and restores the URL after navigation', async () => {
  const fetch = vi.fn(async (path: string) => api(path));
  vi.stubGlobal('fetch', fetch);
  const user = start();
  await screen.findByRole('option', { name: 'Main' });
  await user.type(screen.getByLabelText('Search assets'), 'Unit');
  await waitFor(() => expect(fetch.mock.calls.some(([path]) => path.includes('q=Unit'))).toBe(true));
  for (const [label, value] of [['Plant', '2'], ['Asset type', '8'], ['Model', 'nis_50_32_160'], ['Status', 'active']]) {
    await user.selectOptions(screen.getByLabelText(label), value);
  }
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  expect(fetch.mock.calls.at(-1)?.[0]).toBe('/api/v1/assets?plant_id=2&asset_type_id=8&model_key=nis_50_32_160&status=active&q=Unit&page=2');
  expect(fetch.mock.calls.every(([path]) => path.startsWith('/api/v1/assets'))).toBe(true);
  await user.click(await screen.findByText('Transfer pump'));
  await user.click(await screen.findByRole('link', { name: 'Asset Explorer' }));
  expect(screen.getByLabelText('Search assets')).toHaveValue('Unit');
  await user.click(screen.getByText('Clear filters'));
  expect(screen.getByLabelText('Search assets')).toHaveValue('');
});

it('synchronizes keyboard and mesh selection, hierarchy, metadata, context and tabs', async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => api(path)));
  const user = start('/assets/3');
  const target = await screen.findByRole('button', { name: 'Impeller' });
  target.focus();
  await user.keyboard('{Enter}');
  expect(await screen.findByText('Move fluid')).toBeInTheDocument();
  expect(screen.getByText('Pick mesh impeller impeller')).toBeInTheDocument();
  expect(screen.getAllByText('Not provided')).toHaveLength(2);
  await user.keyboard(' ');
  expect(target).toHaveAttribute('aria-pressed', 'false');
  await user.click(screen.getByLabelText('Collapse Casing'));
  await user.click(screen.getByText('Pick mesh'));
  expect(await screen.findByRole('button', { name: 'Impeller' })).toHaveAttribute('aria-pressed', 'true');
  await user.click(screen.getByText('Copilot context'));
  expect(screen.getByText('Transfer pump · Impeller')).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Create maintenance draft' }),
  ).toHaveAttribute('href', '/maintenance?asset=3&component=impeller');
  expect(screen.getByRole('link', { name: 'Open in Copilot' })).toHaveAttribute(
    'href',
    '/copilot?asset=3&component=impeller',
  );
  await user.click(screen.getByText('Hide'));
  expect(screen.getByLabelText('Hidden')).toBeInTheDocument();
  await user.click(screen.getByText('Show all'));
  expect(screen.queryByLabelText('Hidden')).toBeNull();
  screen.getByRole('tab', { name: 'Overview' }).focus();
  for (const [tab, text] of [['Rules', 'No linked rules.'], ['Documents', 'Asset instance'], ['Details', 'Unit-45'], ['Overview', 'Components']]) {
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: tab })).toHaveFocus();
    expect(within(screen.getByRole('tabpanel')).getAllByText(text).length).toBeGreaterThan(0);
  }
});

it('discards late metadata after selecting a different component', async () => {
  let finish!: (r: Response) => void;
  const slow = new Promise<Response>(resolve => { finish = resolve; });
  vi.stubGlobal('fetch', vi.fn(async (path: string) => path.endsWith('/impeller') ? slow : api(path)));
  const user = start('/assets/3');
  await user.click(await screen.findByText('Impeller'));
  await user.click(screen.getByRole('button', { name: 'Casing' }));
  await screen.findByText('Enclose');
  await act(async () => finish(api('/impeller')));
  expect(screen.queryByText('Move fluid')).toBeNull();
});

it.each([[401, 'Sign in'], [403, 'outside your assigned scope'], [404, 'not found'], [422, 'supplied values'], [500, 'could not complete']] as const)(
  'handles HTTP %i safely', async (status, message) => {
    vi.stubGlobal('fetch', async () => response({ code: 'forbidden_plant', message: 'private trace' }, status));
    start();
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText('private trace')).toBeNull();
  });

it('recovers from offline and shows empty results', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(Error()).mockImplementation(async () => response({ ...page, items: [], total: 0 })));
  const user = start();
  expect(screen.getByRole('status')).toBeInTheDocument();
  expect(await screen.findByRole('alert')).toHaveTextContent('offline');
  await user.click(screen.getByText('Retry'));
  expect(await screen.findByText(/No assets found/)).toBeInTheDocument();
});

it('uses authorized document IDs and separates plant, instance and component scopes', async () => {
  const document = { id: 10, title: 'Part manual', file_name: 'manual.pdf', scope: 'part', part_label: 'Impeller', kind: 'manual' };
  const data = {
    ...asset, documents: [document],
    machine_documents: [{ ...document, id: 11, title: 'Machine manual', scope: 'asset', part_label: null }],
    plant_documents: [{ ...document, id: 12, title: 'Plant manual', scope: 'plant', part_label: null }],
  };
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
    expect(init.credentials).toBe('include');
    if (path.endsWith('/3')) return response(data);
    if (path.endsWith('/impeller')) return response({ ...wheel, documents: [document], rules: [] });
    return api(path);
  }));
  const user = start('/assets/3');
  await user.click(await screen.findByText('Impeller'));
  expect(await screen.findByRole('link', { name: 'Part manual' })).toHaveAttribute('href', '/api/v1/documents/10/download');
  expect(screen.queryByText('Plant manual')).toBeNull();
  await user.click(screen.getByRole('tab', { name: 'Documents' }));
  for (const doc of [...data.documents, ...data.machine_documents, ...data.plant_documents]) {
    expect(screen.getByRole('link', { name: doc.title })).toHaveAttribute('href', '/api/v1/documents/' + doc.id + '/download');
  }
});
