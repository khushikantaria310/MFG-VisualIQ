import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '@/App';
import type {
  CurrentUser,
  MaintenanceAsset,
  MaintenancePart,
  WorkOrder,
  WorkOrderHistoryEntry,
} from '@/api/maintenance';
import {
  adminUser,
  approverUser,
  maintenanceAsset,
  maintenanceHistory,
  maintenanceOrder,
  maintenancePart,
} from '@/test/maintenanceFixture';
import { managerUser, technicianUser } from '@/test/studioFixture';
import MaintenancePage from './MaintenancePage';

const BASE = '/api/v1/';

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function errorResponse(status: number, code: string) {
  return response({ detail: 'error', code }, status);
}

function normalize(input: RequestInfo | URL) {
  const url = typeof input === 'string' ? input : input.toString();
  return url.startsWith(BASE) ? url.slice(BASE.length) : url;
}

interface FetchOptions {
  me?: CurrentUser;
  meStatus?: number;
  orders?: WorkOrder[];
  ordersStatus?: number;
  ordersCode?: string;
  history?: WorkOrderHistoryEntry[];
  assets?: MaintenanceAsset[];
  parts?: MaintenancePart[];
  onRequest?: (
    path: string,
    method: string,
    init?: RequestInit,
  ) => Response | undefined;
}

function setupFetch(options: FetchOptions = {}) {
  const me = options.me ?? managerUser;
  const orders = [...(options.orders ?? [maintenanceOrder()])];
  const assets = options.assets ?? [maintenanceAsset()];
  const parts = options.parts ?? [maintenancePart()];
  const baseHistory =
    options.history ??
    (orders.length === 1 ? [maintenanceHistory()] : []);
  const historyByOrder = new Map<number, WorkOrderHistoryEntry[]>();
  orders.forEach((order, index) => {
    historyByOrder.set(order.id, index === 0 ? [...baseHistory] : []);
  });
  let nextOrderId = Math.max(0, ...orders.map((order) => order.id)) + 1;
  let nextHistoryId =
    Math.max(100, ...baseHistory.map((entry) => entry.id)) + 1;

  function record(
    orderId: number,
    action: string,
    summary: string,
    details: Record<string, unknown> = {},
  ) {
    const entries = historyByOrder.get(orderId) ?? [];
    entries.push(
      maintenanceHistory({
        id: nextHistoryId++,
        user_id: me.id,
        action,
        summary,
        details_json: details,
      }),
    );
    historyByOrder.set(orderId, entries);
  }

  function updateOrder(id: number, patch: Partial<WorkOrder>) {
    const index = orders.findIndex((order) => order.id === id);
    if (index < 0) return null;
    const updated = {
      ...orders[index],
      ...patch,
      updated_at: '2027-01-01T11:00:00+00:00',
    };
    orders[index] = updated;
    return updated;
  }

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = normalize(input);
    const method = init?.method ?? 'GET';
    const custom = options.onRequest?.(path, method, init);
    if (custom) return custom;

    const parsed = new URL(path, 'http://localhost');
    const pathname = parsed.pathname.replace(/^\/+/, '');

    if (pathname === 'auth/me' && method === 'GET') {
      if (options.meStatus) {
        return errorResponse(options.meStatus, 'unauthorized');
      }
      return response(me);
    }

    if (pathname === 'assets' && method === 'GET') {
      return response({
        items: assets,
        total: assets.length,
        page: 1,
        page_size: 100,
      });
    }

    const componentsMatch = pathname.match(/^assets\/(\d+)\/components$/);
    if (componentsMatch && method === 'GET') {
      return response({ items: parts });
    }

    if (pathname === 'work-orders' && method === 'GET') {
      if (options.ordersStatus) {
        return errorResponse(options.ordersStatus, options.ordersCode ?? 'error');
      }
      const status = parsed.searchParams.get('status');
      const filtered = status
        ? orders.filter((order) => order.status === status)
        : orders;
      return response({
        items: filtered,
        total: filtered.length,
        page: 1,
        page_size: 100,
      });
    }

    if (pathname === 'work-orders' && method === 'POST') {
      const payload = JSON.parse(String(init?.body ?? '{}')) as Record<
        string,
        unknown
      >;
      const asset = assets.find((item) => item.id === payload.asset_id);
      const part = parts.find((item) => item.id === payload.type_part_id);
      const created = maintenanceOrder({
        id: nextOrderId++,
        asset_id: Number(payload.asset_id),
        asset_name: asset?.name ?? 'Selected asset',
        asset_tag: asset?.tag ?? 'ASSET',
        plant_id: asset?.plant_id ?? me.plant_id ?? 1,
        plant_name: asset?.plant_name ?? 'Main plant',
        asset_type_name: asset?.asset_type_name ?? 'Demo asset type',
        type_part_id: payload.type_part_id ? Number(payload.type_part_id) : null,
        part_label: part?.label ?? null,
        component_id: part?.component_id ?? null,
        title: String(payload.title ?? ''),
        description: (payload.description as string | null) ?? null,
        safety_notes: (payload.safety_notes as string | null) ?? null,
        missing_info: (payload.missing_info as string[] | null) ?? null,
        comments: (payload.comments as string | null) ?? null,
        status: 'DRAFT',
        source: 'manual',
        created_by: me.id,
        evidence_urls: [],
      });
      orders.unshift(created);
      record(
        created.id,
        'create',
        `Work order #${created.id}: create.`,
        { new_status: 'DRAFT', comments: created.comments },
      );
      return response(created, 201);
    }

    const orderMatch = pathname.match(/^work-orders\/(\d+)$/);
    if (orderMatch && method === 'GET') {
      const order = orders.find((item) => item.id === Number(orderMatch[1]));
      return order ? response(order) : errorResponse(404, 'not_found');
    }
    if (orderMatch && method === 'PATCH') {
      const id = Number(orderMatch[1]);
      const payload = JSON.parse(String(init?.body ?? '{}')) as Partial<WorkOrder>;
      const updated = updateOrder(id, {
        asset_id: payload.asset_id,
        type_part_id: payload.type_part_id,
        part_label:
          parts.find((part) => part.id === payload.type_part_id)?.label ?? null,
        component_id:
          parts.find((part) => part.id === payload.type_part_id)?.component_id ??
          null,
        title: payload.title,
        description: payload.description,
        safety_notes: payload.safety_notes,
        missing_info: payload.missing_info,
        comments: payload.comments,
      });
      if (!updated) return errorResponse(404, 'not_found');
      record(id, 'edit', `Work order #${id}: edit.`, {
        comments: payload.comments,
      });
      return response(updated);
    }

    const historyMatch = pathname.match(/^work-orders\/(\d+)\/history$/);
    if (historyMatch && method === 'GET') {
      return response(historyByOrder.get(Number(historyMatch[1])) ?? []);
    }

    const submitMatch = pathname.match(/^work-orders\/(\d+)\/submit$/);
    if (submitMatch && method === 'POST') {
      const id = Number(submitMatch[1]);
      const updated = updateOrder(id, { status: 'PENDING_APPROVAL' });
      if (!updated) return errorResponse(404, 'not_found');
      record(id, 'submit', `Work order #${id}: submit.`, {
        previous_status: 'DRAFT',
        new_status: 'PENDING_APPROVAL',
      });
      return response(updated);
    }

    const evidenceMatch = pathname.match(/^work-orders\/(\d+)\/evidence$/);
    if (evidenceMatch && method === 'POST') {
      const id = Number(evidenceMatch[1]);
      const form = init?.body as FormData;
      const files = form.getAll('files') as File[];
      const order = orders.find((item) => item.id === id);
      if (!order) return errorResponse(404, 'not_found');
      const urls = [
        ...order.evidence_urls,
        ...files.map((file) => `/api/v1/evidence/${file.name}`),
      ];
      const updated = updateOrder(id, { evidence_urls: urls });
      record(id, 'evidence', `Work order #${id}: evidence.`, {
        evidence_count: files.length,
      });
      return response(updated);
    }

    const approveMatch = pathname.match(/^work-orders\/(\d+)\/approve$/);
    if (approveMatch && method === 'POST') {
      const id = Number(approveMatch[1]);
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        comments?: string;
      };
      const updated = updateOrder(id, {
        status: 'OPEN',
        approved_by: me.id,
        approved_by_name: me.full_name,
        approved_at: '2027-01-01T11:00:00+00:00',
      });
      if (!updated) return errorResponse(404, 'not_found');
      record(id, 'approve', `Work order #${id}: approve.`, {
        comments: payload.comments,
        previous_status: 'PENDING_APPROVAL',
        new_status: 'OPEN',
      });
      return response(updated);
    }

    const rejectMatch = pathname.match(/^work-orders\/(\d+)\/reject$/);
    if (rejectMatch && method === 'POST') {
      const id = Number(rejectMatch[1]);
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        reason: string;
        comments?: string;
      };
      const updated = updateOrder(id, {
        status: 'DISMISSED',
        rejection_reason: payload.reason,
      });
      if (!updated) return errorResponse(404, 'not_found');
      record(id, 'reject', `Work order #${id}: reject.`, {
        reason: payload.reason,
        comments: payload.comments,
        new_status: 'DISMISSED',
      });
      return response(updated);
    }

    const holdMatch = pathname.match(/^approver\/work-orders\/(\d+)\/hold$/);
    if (holdMatch && method === 'POST') {
      const id = Number(holdMatch[1]);
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        hold_reason: string;
      };
      const updated = updateOrder(id, {
        status: 'ON_HOLD',
        hold_reason: payload.hold_reason,
      });
      if (!updated) return errorResponse(404, 'not_found');
      record(id, 'hold', `Work order #${id}: hold.`, {
        hold_reason: payload.hold_reason,
        new_status: 'ON_HOLD',
      });
      return response(updated);
    }

    const qaCloseMatch = pathname.match(/^approver\/work-orders\/(\d+)\/qa-close$/);
    if (qaCloseMatch && method === 'POST') {
      const id = Number(qaCloseMatch[1]);
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        notes?: string;
      };
      const updated = updateOrder(id, {
        status: 'CLOSED',
        qa_notes: payload.notes ?? null,
        closed_by: me.id,
        closed_at: '2027-01-01T11:00:00+00:00',
      });
      if (!updated) return errorResponse(404, 'not_found');
      record(id, 'qa_close', `Work order #${id}: qa_close.`, {
        notes: payload.notes,
        new_status: 'CLOSED',
      });
      return response(updated);
    }

    const startMatch = pathname.match(/^technician\/work-orders\/(\d+)\/start$/);
    if (startMatch && method === 'POST') {
      const id = Number(startMatch[1]);
      const updated = updateOrder(id, {
        status: 'IN_PROGRESS',
        assigned_tech_id: me.id,
        assigned_tech_name: me.full_name,
      });
      if (!updated) return errorResponse(404, 'not_found');
      record(id, 'start', `Work order #${id}: start.`, {
        new_status: 'IN_PROGRESS',
      });
      return response(updated);
    }

    const repairMatch = pathname.match(/^technician\/work-orders\/(\d+)\/repair$/);
    if (repairMatch && method === 'PATCH') {
      const id = Number(repairMatch[1]);
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        repair_notes: string;
      };
      const updated = updateOrder(id, {
        repair_notes: payload.repair_notes,
        assigned_tech_id: me.id,
        assigned_tech_name: me.full_name,
      });
      if (!updated) return errorResponse(404, 'not_found');
      record(id, 'repair', `Work order #${id}: repair.`, {
        repair_notes: payload.repair_notes,
      });
      return response(updated);
    }

    const submitQaMatch = pathname.match(
      /^technician\/work-orders\/(\d+)\/submit-qa$/,
    );
    if (submitQaMatch && method === 'POST') {
      const id = Number(submitQaMatch[1]);
      const form = init?.body as FormData;
      const files = form.getAll('files') as File[];
      const order = orders.find((item) => item.id === id);
      if (!order) return errorResponse(404, 'not_found');
      const updated = updateOrder(id, {
        status: 'SUBMITTED_QA',
        repair_notes: String(form.get('repair_notes') ?? ''),
        evidence_urls: [
          ...order.evidence_urls,
          ...files.map((file) => `/api/v1/evidence/${file.name}`),
        ],
      });
      record(id, 'submit_qa', `Work order #${id}: submit_qa.`, {
        new_status: 'SUBMITTED_QA',
      });
      return response(updated);
    }

    return errorResponse(404, 'not_found');
  });

  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock };
}

function renderPage(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <MaintenancePage />
    </MemoryRouter>,
  );
}

function callsTo(
  fetchMock: ReturnType<typeof vi.fn>,
  path: string,
  method = 'GET',
) {
  return fetchMock.mock.calls.filter(
    ([input, init]) =>
      normalize(input as RequestInfo | URL) === path &&
      ((init as RequestInit | undefined)?.method ?? 'GET') === method,
  );
}

afterEach(() => vi.unstubAllGlobals());

it('renders the scoped queue, selected draft details, evidence links, and history', async () => {
  setupFetch({
    orders: [
      maintenanceOrder({
        evidence_urls: ['/api/v1/evidence/proof.png'],
      }),
    ],
    history: [
      maintenanceHistory(),
      maintenanceHistory({
        id: 102,
        action: 'evidence',
        summary: 'Work order #1: evidence.',
        details_json: { evidence_count: 1 },
      }),
    ],
  });
  renderPage();

  expect(
    screen.getByRole('heading', { level: 1, name: 'Maintenance Center' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('note')).toHaveTextContent(
    'Demo data — not live plant telemetry',
  );
  expect(screen.getByRole('note')).toHaveTextContent(/No external CMMS write/);
  expect(
    await screen.findByRole('button', { name: /Check coupling alignment/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(
    await screen.findByRole('heading', {
      level: 2,
      name: 'Check coupling alignment',
    }),
  ).toBeInTheDocument();
  expect(screen.getByText('Isolate power before inspection.')).toBeInTheDocument();
  expect(screen.getByText('Confirm coupling part number')).toBeInTheDocument();
  const link = await screen.findByRole('link', { name: 'proof.png' });
  expect(link).toHaveAttribute('href', '/api/v1/evidence/proof.png');
  expect(await screen.findByText('Draft created')).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'Work-order history' })).toBeInTheDocument();
});

it('validates and creates a local demo draft with safety notes, missing information, and comments', async () => {
  const { fetchMock } = setupFetch({ orders: [] });
  const user = userEvent.setup();
  renderPage();

  expect(
    await screen.findByText(
      'No work orders yet. Create a local demo draft to begin the maintenance workflow.',
    ),
  ).toBeInTheDocument();
  await screen.findByLabelText('Asset');

  await user.click(screen.getByRole('button', { name: 'Create draft' }));
  expect(
    screen.getByText('Choose an asset for this work order.'),
  ).toBeInTheDocument();
  expect(screen.getByText('Enter a work-order title.')).toBeInTheDocument();

  await user.selectOptions(screen.getByLabelText('Asset'), '3');
  const component = screen.getByLabelText(/^Component/);
  await waitFor(() => expect(component).toBeEnabled());
  await user.selectOptions(component, '12');
  await user.type(screen.getByLabelText('Title'), 'Inspect coupling alignment');
  await user.type(
    screen.getByLabelText(/^Description/),
    'Inspect coupling after reported noise.',
  );
  await user.type(
    screen.getByLabelText(/^Safety notes/),
    'Isolate power and apply lockout/tagout.',
  );
  await user.type(
    screen.getByLabelText(/^Missing information/),
    'Confirm part number\nCheck spare seal availability',
  );
  await user.type(screen.getByLabelText(/^Comments/), 'Planner note');
  await user.click(screen.getByRole('button', { name: 'Create draft' }));

  await waitFor(() =>
    expect(callsTo(fetchMock, 'work-orders', 'POST')).toHaveLength(1),
  );
  const post = callsTo(fetchMock, 'work-orders', 'POST')[0];
  expect(JSON.parse(String((post[1] as RequestInit).body))).toEqual({
    asset_id: 3,
    type_part_id: 12,
    title: 'Inspect coupling alignment',
    description: 'Inspect coupling after reported noise.',
    safety_notes: 'Isolate power and apply lockout/tagout.',
    missing_info: ['Confirm part number', 'Check spare seal availability'],
    comments: 'Planner note',
  });

  expect(
    await screen.findByText('Draft work order #1 created.'),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', {
      level: 2,
      name: 'Inspect coupling alignment',
    }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Title')).toHaveValue('');
  expect(screen.getByLabelText('Asset')).toHaveValue('');
});

it('edits a draft, uploads evidence, and submits it for approval', async () => {
  const { fetchMock } = setupFetch();
  const user = userEvent.setup();
  renderPage();

  await screen.findByRole('heading', {
    level: 2,
    name: 'Check coupling alignment',
  });
  await user.click(screen.getByRole('button', { name: 'Edit draft' }));
  const region = screen.getByRole('region', { name: 'Edit draft form' });
  const titleInput = await within(region).findByLabelText('Title');
  await user.clear(titleInput);
  await user.type(titleInput, 'Adjusted coupling check');
  await user.click(
    within(region).getByRole('button', { name: 'Save draft changes' }),
  );

  await waitFor(() =>
    expect(callsTo(fetchMock, 'work-orders/1', 'PATCH')).toHaveLength(1),
  );
  const patch = callsTo(fetchMock, 'work-orders/1', 'PATCH')[0];
  expect(JSON.parse(String((patch[1] as RequestInit).body))).toMatchObject({
    asset_id: 3,
    type_part_id: 12,
    title: 'Adjusted coupling check',
    safety_notes: 'Isolate power before inspection.',
    missing_info: ['Confirm coupling part number'],
  });
  expect(
    await screen.findByText('Draft work order #1 updated.'),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', {
      level: 2,
      name: 'Adjusted coupling check',
    }),
  ).toBeInTheDocument();

  const file = new File(['proof'], 'proof.png', { type: 'image/png' });
  await user.upload(await screen.findByLabelText('Evidence files'), file);
  await user.click(screen.getByRole('button', { name: 'Upload evidence' }));

  await waitFor(() =>
    expect(callsTo(fetchMock, 'work-orders/1/evidence', 'POST')).toHaveLength(1),
  );
  const evidenceCall = callsTo(fetchMock, 'work-orders/1/evidence', 'POST')[0];
  const form = (evidenceCall[1] as RequestInit).body as FormData;
  expect(form.get('files')).toBeInstanceOf(File);
  expect((form.get('files') as File).name).toBe('proof.png');
  expect(
    await screen.findByText('Uploaded 1 evidence file to work order #1.'),
  ).toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'proof.png' })).toHaveAttribute(
    'href',
    '/api/v1/evidence/proof.png',
  );

  await user.click(
    await screen.findByRole('button', { name: 'Submit for approval' }),
  );
  await waitFor(() =>
    expect(callsTo(fetchMock, 'work-orders/1/submit', 'POST')).toHaveLength(1),
  );
  expect(
    await screen.findByText('Work order #1 submitted for approval.'),
  ).toBeInTheDocument();
  expect(await screen.findByText('Submitted for approval')).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getAllByText('Pending approval').length).toBeGreaterThan(0),
  );
});

it('lets an approver approve with comments and place the order on hold', async () => {
  const { fetchMock } = setupFetch({
    me: approverUser,
    orders: [
      maintenanceOrder({
        status: 'PENDING_APPROVAL',
        created_by: 2,
      }),
    ],
  });
  const user = userEvent.setup();
  renderPage();

  expect(
    await screen.findByRole('heading', {
      level: 2,
      name: 'Check coupling alignment',
    }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Create draft' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText(/Draft creation is available to Plant Admin/),
  ).toBeInTheDocument();

  const approval = await screen.findByRole('region', {
    name: 'Approver actions',
  });
  await user.type(
    within(approval).getByLabelText(/Approval comments/),
    'Checked safety notes',
  );
  await user.click(within(approval).getByRole('button', { name: 'Approve' }));

  await waitFor(() =>
    expect(callsTo(fetchMock, 'work-orders/1/approve', 'POST')).toHaveLength(1),
  );
  const approveCall = callsTo(fetchMock, 'work-orders/1/approve', 'POST')[0];
  expect(JSON.parse(String((approveCall[1] as RequestInit).body))).toEqual({
    comments: 'Checked safety notes',
  });
  expect(await screen.findByText('Work order #1 approved.')).toBeInTheDocument();

  const holdRegion = await screen.findByRole('region', {
    name: 'Approver actions',
  });
  await user.type(
    within(holdRegion).getByLabelText('Hold reason'),
    'Waiting for spare bearing',
  );
  await user.click(
    within(holdRegion).getByRole('button', { name: 'Place on hold' }),
  );
  await waitFor(() =>
    expect(
      callsTo(fetchMock, 'approver/work-orders/1/hold', 'POST'),
    ).toHaveLength(1),
  );
  const holdCall = callsTo(fetchMock, 'approver/work-orders/1/hold', 'POST')[0];
  expect(JSON.parse(String((holdCall[1] as RequestInit).body))).toEqual({
    hold_reason: 'Waiting for spare bearing',
  });
  expect(
    await screen.findByText('Work order #1 placed on hold.'),
  ).toBeInTheDocument();
  expect((await screen.findAllByText('On hold')).length).toBeGreaterThan(0);
});

it('requires a rejection reason, records comments, and shows a terminal read-only state', async () => {
  const { fetchMock } = setupFetch({
    me: approverUser,
    orders: [maintenanceOrder({ status: 'PENDING_APPROVAL' })],
  });
  const user = userEvent.setup();
  renderPage();

  const region = await screen.findByRole('region', { name: 'Approver actions' });
  await user.click(within(region).getByRole('button', { name: 'Reject' }));
  expect(
    within(region).getByText('Enter a rejection reason.'),
  ).toBeInTheDocument();

  await user.type(
    within(region).getByLabelText('Rejection reason'),
    'Duplicate of existing work order',
  );
  await user.type(
    within(region).getByLabelText(/Rejection comments/),
    'See alert #4',
  );
  await user.click(within(region).getByRole('button', { name: 'Reject' }));

  await waitFor(() =>
    expect(callsTo(fetchMock, 'work-orders/1/reject', 'POST')).toHaveLength(1),
  );
  const rejectCall = callsTo(fetchMock, 'work-orders/1/reject', 'POST')[0];
  expect(JSON.parse(String((rejectCall[1] as RequestInit).body))).toEqual({
    reason: 'Duplicate of existing work order',
    comments: 'See alert #4',
  });
  expect(
    await screen.findByText('Work order #1 rejected and dismissed.'),
  ).toBeInTheDocument();
  expect(
    await screen.findByText(
      'This work order is terminal; no further changes are allowed.',
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('region', { name: 'Approver actions' }),
  ).not.toBeInTheDocument();
});

it('lets an approver close a submitted work order after QA', async () => {
  const { fetchMock } = setupFetch({
    me: approverUser,
    orders: [maintenanceOrder({ status: 'SUBMITTED_QA' })],
  });
  const user = userEvent.setup();
  renderPage();

  const region = await screen.findByRole('region', { name: 'Approver actions' });
  await user.type(
    within(region).getByLabelText(/QA close notes/),
    'Verified repair evidence',
  );
  await user.click(
    within(region).getByRole('button', { name: 'Close after QA' }),
  );

  await waitFor(() =>
    expect(
      callsTo(fetchMock, 'approver/work-orders/1/qa-close', 'POST'),
    ).toHaveLength(1),
  );
  const closeCall = callsTo(fetchMock, 'approver/work-orders/1/qa-close', 'POST')[0];
  expect(JSON.parse(String((closeCall[1] as RequestInit).body))).toEqual({
    notes: 'Verified repair evidence',
  });
  expect(
    await screen.findByText('Work order #1 closed after QA.'),
  ).toBeInTheDocument();
  expect((await screen.findAllByText('Closed')).length).toBeGreaterThan(0);
});

it('lets an assigned technician start work, save repair notes, and submit for QA with evidence', async () => {
  const { fetchMock } = setupFetch({
    me: technicianUser,
    orders: [
      maintenanceOrder({
        status: 'OPEN',
        source: 'manual',
        tier: 'EMERGENCY_4H',
        created_by: 3,
        assigned_tech_id: null,
        approved_by: 4,
        approved_by_name: 'Asha Approver',
        approved_at: '2027-01-01T10:45:00+00:00',
      }),
    ],
  });
  const user = userEvent.setup();
  renderPage();

  await screen.findByRole('heading', {
    level: 2,
    name: 'Check coupling alignment',
  });
  await user.click(await screen.findByRole('button', { name: 'Start work' }));
  await waitFor(() =>
    expect(
      callsTo(fetchMock, 'technician/work-orders/1/start', 'POST'),
    ).toHaveLength(1),
  );
  expect(await screen.findByText('Work order #1 started.')).toBeInTheDocument();

  let region = await screen.findByRole('region', { name: 'Technician actions' });
  await user.click(within(region).getByRole('button', { name: 'Save repair notes' }));
  expect(
    within(region).getByText('Repair notes must be at least 5 characters.'),
  ).toBeInTheDocument();

  await user.type(
    within(region).getByLabelText('Repair notes'),
    'Replaced coupling bolts and checked alignment.',
  );
  await user.click(within(region).getByRole('button', { name: 'Save repair notes' }));
  await waitFor(() =>
    expect(
      callsTo(fetchMock, 'technician/work-orders/1/repair', 'PATCH'),
    ).toHaveLength(1),
  );
  const repairCall = callsTo(
    fetchMock,
    'technician/work-orders/1/repair',
    'PATCH',
  )[0];
  expect(JSON.parse(String((repairCall[1] as RequestInit).body))).toEqual({
    repair_notes: 'Replaced coupling bolts and checked alignment.',
  });
  expect(
    await screen.findByText('Repair notes saved for work order #1.'),
  ).toBeInTheDocument();

  region = await screen.findByRole('region', { name: 'Technician actions' });
  expect(within(region).getByLabelText('Repair notes')).toHaveValue(
    'Replaced coupling bolts and checked alignment.',
  );
  const file = new File(['qa'], 'qa-proof.png', { type: 'image/png' });
  await user.upload(within(region).getByLabelText(/QA evidence files/), file);
  await user.click(within(region).getByRole('button', { name: 'Submit for QA' }));

  await waitFor(() =>
    expect(
      callsTo(fetchMock, 'technician/work-orders/1/submit-qa', 'POST'),
    ).toHaveLength(1),
  );
  const qaCall = callsTo(
    fetchMock,
    'technician/work-orders/1/submit-qa',
    'POST',
  )[0];
  const qaForm = (qaCall[1] as RequestInit).body as FormData;
  expect(qaForm.get('repair_notes')).toBe(
    'Replaced coupling bolts and checked alignment.',
  );
  expect((qaForm.get('files') as File).name).toBe('qa-proof.png');
  expect(
    await screen.findByText('Work order #1 submitted for QA.'),
  ).toBeInTheDocument();
  expect(
    (await screen.findAllByText('Submitted for QA')).length,
  ).toBeGreaterThan(0);
});

it('shows read-only empty state for an admin', async () => {
  setupFetch({ me: adminUser, orders: [] });
  renderPage();

  expect(
    await screen.findByText('No work orders are visible in your scope.'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Create draft' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText(/Draft creation is available to Plant Admin/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'Select a work order from the queue to view details, actions, evidence, and history.',
    ),
  ).toBeInTheDocument();
});

it('renders at the /maintenance route and filters the queue by status', async () => {
  const { fetchMock } = setupFetch({
    orders: [
      maintenanceOrder(),
      maintenanceOrder({
        id: 2,
        title: 'Closed inspection follow-up',
        status: 'CLOSED',
      }),
    ],
  });
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/maintenance']}>
      <AppRoutes />
    </MemoryRouter>,
  );

  expect(
    await screen.findByRole('heading', { level: 1, name: 'Maintenance Center' }),
  ).toBeInTheDocument();
  expect(screen.queryByText('Shell only')).not.toBeInTheDocument();
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
  expect(within(nav).getByRole('link', { name: 'Maintenance Center' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await user.selectOptions(
    await screen.findByLabelText('Filter by status'),
    'CLOSED',
  );
  await waitFor(() =>
    expect(
      callsTo(fetchMock, 'work-orders?page_size=100&status=CLOSED'),
    ).toHaveLength(1),
  );
  expect(
    await screen.findByRole('button', { name: /Closed inspection follow-up/ }),
  ).toBeInTheDocument();
});

it('surfaces 403 scope errors and 401 sign-in states', async () => {
  setupFetch({
    me: managerUser,
    ordersStatus: 403,
    ordersCode: 'forbidden_plant',
  });
  const { unmount } = renderPage();
  expect(
    await screen.findByRole('alert'),
  ).toHaveTextContent('This plant is outside your assigned scope.');
  unmount();

  setupFetch({ meStatus: 401 });
  renderPage();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Sign in to access assets.',
  );
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
});

it('deep-links selected work-order context into the embedded viewer and Copilot handoff', async () => {
  setupFetch({
    orders: [maintenanceOrder({ id: 7 })],
  });
  renderPage('/maintenance?order=7');

  const viewer = await screen.findByRole('region', {
    name: 'Work-order asset viewer',
  });
  expect(
    within(viewer).getByText(/Embedded illustrative demo geometry/),
  ).toBeInTheDocument();
  expect(
    within(viewer).getByText('Illustrative demo geometry - not engineering CAD'),
  ).toBeInTheDocument();
  expect(
    within(viewer).getByRole('link', { name: 'Open asset workspace' }),
  ).toHaveAttribute('href', '/assets/3');
  expect(
    within(viewer).getByRole('link', { name: 'Ask Copilot about this asset' }),
  ).toHaveAttribute('href', '/copilot?asset=3&component=adapterBracket');
  expect(
    await within(viewer).findByText('Lantern Adapter Bracket'),
  ).toBeInTheDocument();
});

it('prefills a draft from asset/component query parameters and deep-links approval status', async () => {
  setupFetch({
    orders: [maintenanceOrder({ id: 2, status: 'PENDING_APPROVAL' })],
  });
  const first = renderPage('/maintenance?asset=3&component=adapterBracket');

  expect(await screen.findByLabelText('Asset')).toHaveValue('3');
  const componentSelect = screen.getByLabelText(/^Component/);
  await waitFor(() => expect(componentSelect).toHaveValue('12'));
  expect(screen.getByLabelText('Filter by status')).toHaveValue('');
  first.unmount();

  const { fetchMock } = setupFetch({
    me: approverUser,
    orders: [maintenanceOrder({ id: 2, status: 'PENDING_APPROVAL' })],
  });
  renderPage('/maintenance?status=PENDING_APPROVAL&order=2');

  expect(await screen.findByLabelText('Filter by status')).toHaveValue(
    'PENDING_APPROVAL',
  );
  await waitFor(() =>
    expect(
      callsTo(fetchMock, 'work-orders?page_size=100&status=PENDING_APPROVAL'),
    ).toHaveLength(1),
  );
  expect(
    await screen.findByRole('heading', {
      level: 2,
      name: 'Check coupling alignment',
    }),
  ).toBeInTheDocument();
});
