import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import { canManage, SessionContext, type CurrentUser } from '@/api/auth';
import type { Model } from '@/api/administration';
import { navigationFor } from '@/app/navigation';
import { adminUser, approverUser, maintenanceAsset } from '@/test/maintenanceFixture';
import { managerUser, technicianUser } from '@/test/studioFixture';
import { hierarchyError, metricError } from '@/components/administration/validation';
import AdministrationPage from './AdministrationPage';

const metric = { key: 'rpm', label: 'Speed', unit: 'rpm', min_value: 0, max_value: 500 };
const model: Model = {
  name: 'Pump', category: 'Pump', description: '', code: 'NIS', model_key: 'nis_50_32_160',
  default_metrics: [metric],
  parts: ['body', 'rotor', 'blade'].map(component_id => ({
    component_id, parent_component_id: null, label: component_id, explode_vector: [0, 1, 0],
  })),
};
const asset = maintenanceAsset();
const plant = { name: 'Main', id: 1, is_active: true, code: 'MAIN' };
const type = { ...plant, id: 2, name: 'Pump' };

function setup(path: string, user: CurrentUser = adminUser) {
  const writes = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    const api = pathname.replace('/api/v1/', '');
    if (init.method === 'POST') {
      writes(api, init.body ? JSON.parse(String(init.body)) : undefined);
      return Response.json({ message: 'Review this record.' }, { status: 409 });
    }
    if (api === 'asset-models') return Response.json([model]);
    if (api === 'assets/check-tag') return Response.json({ available: searchParams.get('tag') !== 'NIS-01' });
    if (api === 'assets/3') return Response.json({ ...asset, parts: [], metrics: [metric] });
    const lists: Record<string, unknown[]> = {
      plants: [plant], 'asset-types': [type], assets: [asset],
      alerts: [{ id: 7, title: 'Inspect', status: 'OPEN', tier: 'INSPECTION_ALERT',
        asset_tag: asset.tag, asset_id: 3, created_at: '2026-01-01T00:00:00Z' }],
    };
    return Response.json({ items: lists[api], page: 1, page_size: 10, total: 1 });
  }));
  render(
    <MemoryRouter initialEntries={['/administration/' + path]}>
      <SessionContext.Provider value={{ data: user, retry: vi.fn() }}>
        <Routes><Route path="/administration/*" element={<AdministrationPage />} /></Routes>
      </SessionContext.Provider>
    </MemoryRouter>,
  );
  return writes;
}
afterEach(() => vi.unstubAllGlobals());

function change(label: string | RegExp, value: string, index = 0) {
  fireEvent.change(screen.getAllByLabelText(label)[index], { target: { value } });
}
function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it.each([technicianUser, approverUser, { ...managerUser, plant_id: null }])(
  'denies administration links and deep links for $role without scope', user => {
    setup('plants/new', user);
    expect(navigationFor(canManage(user)).some(item => item.id === 'administration')).toBe(false);
    expect(screen.getByRole('alert')).toHaveTextContent('Administration requires');
    expect(fetch).not.toHaveBeenCalled();
  },
);

it('allows scoped navigation but blocks plant creation by plant administrators', () => {
  setup('plants/new', managerUser);
  expect(navigationFor(canManage(managerUser)).some(item => item.id === 'administration')).toBe(true);
  expect(screen.getByRole('alert')).toHaveTextContent('Only an Admin');
});

it('preserves plant values and displays a rejected write', async () => {
  const writes = setup('plants/new');
  change('Plant name', 'Factory');
  change('Plant code', 'MAIN');
  press('Create plant');
  expect(await screen.findByRole('alert')).toHaveTextContent('Review this record.');
  expect(screen.getByLabelText('Plant name')).toHaveValue('Factory');
  expect(writes).toHaveBeenCalledWith('plants', { name: 'Factory', code: 'MAIN', location: '' });
});

it('creates a type from the selected manifest including its components and metrics', async () => {
  const writes = setup('machine-types/new');
  await screen.findByLabelText('Type code');
  change('Type code', 'TEST');
  change('Machine type name', 'Test pump');
  press('Create machine type');
  await screen.findByRole('alert');
  expect(writes).toHaveBeenCalledWith('asset-types', expect.objectContaining({
    parts: model.parts, metrics: [metric], model_key: model.model_key,
  }));
});

it('rejects duplicate IDs, unknown parents, cycles, deep and fixed geometry changes', () => {
  const [body, rotor, blade] = model.parts;
  const child = { ...rotor, parent_component_id: 'body' };
  expect(hierarchyError([body, child, blade], model)).toBeUndefined();
  expect(hierarchyError([body, body, blade], model)).toMatch(/Duplicate/);
  expect(hierarchyError([body, child], model)).toMatch(/selected model/);
  expect(hierarchyError([body, { ...child, parent_component_id: 'foreign' }, blade], model)).toMatch(/Unknown/);
  expect(hierarchyError([{ ...body, parent_component_id: 'rotor' }, child, blade], model)).toMatch(/ancestor/);
  expect(hierarchyError([body, child, { ...blade, parent_component_id: 'rotor' }], model)).toMatch(/one level/);
  expect(hierarchyError([body, child, blade], { ...model, model_key: 'fanel_mikser' })).toMatch(/fixes/);
  expect(metricError([metric, { ...metric, key: ' RPM ' }])).toMatch(/Duplicate/);
  expect(metricError([{ ...metric, max_value: 0 }])).toMatch(/below/);
});

it('normalizes tags and prevents a known duplicate registration', async () => {
  const writes = setup('assets/new');
  await screen.findByLabelText('Asset tag');
  change('Asset name', 'Transfer pump');
  change('Machine type', '2');
  change('Asset tag', ' nis-01 ');
  await screen.findByText('Tag already in use');
  expect(screen.getByRole('button', { name: 'Register asset' })).toBeDisabled();
  change('Asset tag', ' kt-88 ');
  await screen.findByText('Tag available');
  press('Register asset');
  await screen.findByRole('alert');
  expect(writes).toHaveBeenCalledWith('assets', expect.objectContaining({
    plant_id: 1, asset_type_id: 2, tag: 'KT-88',
  }));
});

it('validates ranges and sends two OR conditions and only the applicable approval delay', async () => {
  const writes = setup('rules/new?asset=3');
  await screen.findByText('Speed (rpm)');
  change('Rule name', 'Inspect speed');
  change('Match', 'any');
  change('Metric', 'rpm');
  change('Threshold', '420');
  press('Add condition');
  change('Metric', 'rpm', 1);
  change('Operator', 'between', 1);
  change('Threshold', '50', 1);
  change('Upper bound', '40');
  expect(screen.getByLabelText(/Emergency SLA/)).toHaveValue(4);
  change('Response tier', 'inspection');
  expect(screen.queryByLabelText(/Emergency SLA/)).toBeNull();
  expect(screen.getByText('Inspection roles')).toBeVisible();
  change('Response tier', 'workorder');
  expect(screen.getByLabelText(/Automatic approval delay/)).toHaveValue(24);
  change(/Automatic approval delay/, '6');
  press('Save rule');
  expect(await screen.findByRole('alert')).toHaveTextContent('increasing order');
  expect(writes).not.toHaveBeenCalled();
  change('Upper bound', '75');
  press('Save rule');
  await waitFor(() => expect(writes).toHaveBeenCalledWith('rules', expect.objectContaining({
    match: 'any', sla_hours: null, auto_approve_hours: 6,
    conditions: [
      expect.objectContaining({ operator: 'gt', value: 420 }),
      expect.objectContaining({ operator: 'between', value: 50, value_to: 75 }),
    ],
  })));
});

it('submits conversion once and reconciles the alert list on conflict', async () => {
  const writes = setup('alerts');
  await screen.findByText('Raise work order');
  press('Raise work order');
  await screen.findByText('Review this record.');
  expect(writes).toHaveBeenCalledExactlyOnceWith('alerts/7/raise-work-order', undefined);
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/alerts?tier=INSPECTION_ALERT'))).toHaveLength(2);
});
