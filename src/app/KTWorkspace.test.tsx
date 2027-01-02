import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '@/App';
import { ApiError } from '@/api/assets';
import type { CurrentUser } from '@/api/auth';
import {
  approveWorkOrder, closeWorkOrderAfterQa, holdWorkOrder, maintenanceErrorMessage, rejectWorkOrder,
} from '@/api/maintenance';
import { adminUser, approverUser } from '@/test/maintenanceFixture';
import { technicianUser } from '@/test/studioFixture';

afterEach(() => vi.unstubAllGlobals());

function workspace(path: string, initial?: CurrentUser) {
  let account = initial;
  const close = vi.fn();
  let disconnect: ((event: { code: number }) => void) | undefined;
  vi.stubGlobal('WebSocket', class {
    close = close;
    set onclose(callback: typeof disconnect) { disconnect = callback; }
  });
  const requests: URLSearchParams[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/auth/login')) account = technicianUser;
    if (url.endsWith('/auth/logout')) {
      account = undefined;
      return new Response(null, { status: 204 });
    }
    if (!account) return Response.json({}, { status: 401 });
    if (url.includes('auth/')) return Response.json(account);
    const params = new URL(url, 'http://localhost').searchParams;
    if (url.includes('work-orders?')) requests.push(params);
    return Response.json({ items: [], total: 24, page: Number(params.get('page') || 1), page_size: 10 });
  }));
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
  return {
    requests, close, expire: () => {
      account = undefined;
      disconnect?.({ code: 4401 });
    },
  };
}

it('lands technicians on assigned work on explicit login and disposes the session on logout', async () => {
  const { requests, close } = workspace('/');
  await screen.findByRole('heading', { name: 'Sign in to VisualIQ' });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: technicianUser.email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'fixture' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByRole('link', { name: 'Assigned to me' }, { timeout: 5000 })).toHaveAttribute('aria-current', 'page');
  await waitFor(() => expect(requests.at(-1)?.get('queue')).toBe('assigned'));
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await screen.findByRole('heading', { name: 'Sign in to VisualIQ' });
  expect(screen.queryByText(technicianUser.full_name)).toBeNull();
  expect(close).toHaveBeenCalledOnce();
});

it('rechecks an expired stream session and removes the administration shell', async () => {
  const { expire, close } = workspace('/administration/plants', adminUser);
  await screen.findByRole('link', { name: 'Add plant' }, { timeout: 5000 });
  act(expire);
  await screen.findByRole('heading', { name: 'Sign in to VisualIQ' });
  expect(screen.queryByRole('link', { name: 'Administration' })).toBeNull();
  expect(close).toHaveBeenCalledOnce();
});

it.each([
  [technicianUser, 'available', 'OPEN', 'available'],
  [approverUser, 'history', 'DISMISSED', 'history'],
  [approverUser, 'pending', 'PENDING_APPROVAL', null],
  [technicianUser, 'qa', 'SUBMITTED_QA', null],
] as const)('paginates the full $role queue with status and membership intact', async (user, queue, status, filter) => {
  const { requests } = workspace('/maintenance?queue=' + queue + '&status=' + status, user);
  fireEvent.click(await screen.findByRole('button', { name: 'Next page' }, { timeout: 5000 }));
  await waitFor(() => expect(requests.at(-1)?.get('page')).toBe('2'));
  expect(requests.at(-1)?.get('queue')).toBe(filter);
  expect(requests.at(-1)?.get('status')).toBe(status);
  expect(requests.at(-1)?.get('page_size')).toBe('10');
  fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: '' } });
  await waitFor(() => expect(requests.at(-1)?.get('page')).toBeNull());
  expect(requests.at(-1)?.has('status')).toBe(false);
});

it('supplies expected states on all decision routes and explains conflicts', async () => {
  const headers: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    headers.push(init.headers['Expected-Status']);
    return Response.json({});
  }));
  await approveWorkOrder(1, {}, 'PENDING_APPROVAL');
  await rejectWorkOrder(2, { reason: 'Repeated' }, 'ON_HOLD');
  await holdWorkOrder(3, 'Check', 'OPEN');
  await closeWorkOrderAfterQa(4, undefined, 'SUBMITTED_QA');
  expect(headers).toEqual(['PENDING_APPROVAL', 'ON_HOLD', 'OPEN', 'SUBMITTED_QA']);
  expect(maintenanceErrorMessage(new ApiError(409))).toMatch(/changed.*refreshed/);
});
