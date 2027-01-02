import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { subscribeLiveEvents } from './liveEvents';

const sockets: FakeSocket[] = [];
class FakeSocket {
  onopen!: () => void;
  onmessage!: (e: { data: string }) => void;
  onclose!: (e: { code: number }) => void;
  close = vi.fn();
  url: string;
  constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }
}

beforeEach(() => {
  sockets.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('accepts all four canonical payloads and drops malformed and legacy messages', () => {
  const receive = vi.fn();
  const dispose = subscribeLiveEvents(receive);
  const socket = sockets[0];
  expect(socket.url).toBe('ws://' + location.host + '/api/v1/ws/live');
  const item = { id: 2, asset_id: 1, title: 'Check' };
  const events = [
    { type: 'telemetry_point', payload: { asset_id: 1, asset_tag: 'P', ts: '2026-01-01T00:00:00Z',
      metrics: { vibration: 3 }, is_injected: true } },
    { type: 'alert_created', payload: { ...item, tier: 'INSPECTION_ALERT', type_part_id: null } },
    { type: 'work_order_created', payload: { ...item, tier: 'INSPECTION_ALERT', status: 'DRAFT' } },
    { type: 'work_order_updated', payload: { ...item, status: 'OPEN' } },
  ];
  for (const data of ['{', '{"event":"old","data":{}}', '{"type":"alert_created","payload":{}}',
    ...events.map(e => JSON.stringify(e))]) socket.onmessage({ data });
  expect(receive.mock.calls.map(([e]) => e)).toEqual(events);
  dispose();
  expect(socket.close).toHaveBeenCalledOnce();
});

it('backs off on disconnect and cancels pending reconnect on cleanup', () => {
  const dispose = subscribeLiveEvents(vi.fn());
  sockets[0].onclose({ code: 1006 });
  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(2);
  sockets[1].onclose({ code: 1006 });
  vi.advanceTimersByTime(1500);
  expect(sockets).toHaveLength(2);
  dispose();
  vi.runAllTimers();
  expect(sockets).toHaveLength(2);
});

it.each([4401, 4403, 1000])('stops retrying on %i', code => {
  const dispose = subscribeLiveEvents(vi.fn());
  sockets[0].onclose({ code });
  vi.runAllTimers();
  expect(sockets).toHaveLength(1);
  dispose();
});

it('reports connecting, live, reconnecting, unauthorized, and offline statuses', () => {
  const statuses: string[] = [];
  const dispose = subscribeLiveEvents(vi.fn(), {
    onStatus: (status) => statuses.push(status),
  });
  expect(statuses).toEqual(['connecting']);
  sockets[0].onopen();
  expect(statuses.at(-1)).toBe('live');
  sockets[0].onclose({ code: 1006 });
  expect(statuses.at(-1)).toBe('reconnecting');
  vi.advanceTimersByTime(1000);
  expect(sockets).toHaveLength(2);
  expect(statuses.at(-1)).toBe('connecting');
  sockets[1].onclose({ code: 4401 });
  expect(statuses.at(-1)).toBe('unauthorized');
  dispose();

  const offlineDispose = subscribeLiveEvents(vi.fn(), {
    onStatus: (status) => statuses.push(`offline:${status}`),
  });
  sockets[sockets.length - 1].onclose({ code: 1000 });
  expect(statuses.at(-1)).toBe('offline:offline');
  offlineDispose();
});

it('reports unavailable when the browser has no WebSocket support', () => {
  const statuses: string[] = [];
  vi.stubGlobal('WebSocket', undefined);
  const dispose = subscribeLiveEvents(vi.fn(), {
    onStatus: (status) => statuses.push(status),
  });
  expect(statuses).toEqual(['unavailable']);
  dispose();
});
