type Tier = 'EMERGENCY_4H' | 'WARNING_24H_AUTO' | 'INSPECTION_ALERT';
type Item = { id: number; asset_id: number; title: string };
export type LiveEvent =
  | { type: 'telemetry_point'; payload: { asset_id: number; asset_tag: string; ts: string;
      metrics: Record<string, number>; is_injected: boolean } }
  | { type: 'alert_created'; payload: Item & { type_part_id: number | null; tier: Tier } }
  | { type: 'work_order_created'; payload: Item & { tier: Tier; status: string } }
  | { type: 'work_order_updated'; payload: Item & { status: string } };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isLiveEvent(value: unknown): value is LiveEvent {
  if (!record(value) || !record(value.payload)) return false;
  const p = value.payload;
  if (!Number.isInteger(p.asset_id)) return false;
  if (value.type === 'telemetry_point') {
    return typeof p.asset_tag === 'string' && typeof p.ts === 'string' &&
      typeof p.is_injected === 'boolean' && record(p.metrics) && Object.values(p.metrics).every(Number.isFinite);
  }
  if (!Number.isInteger(p.id) || typeof p.title !== 'string') return false;
  if (value.type === 'work_order_updated') return typeof p.status === 'string';
  if (p.tier !== 'EMERGENCY_4H' && p.tier !== 'WARNING_24H_AUTO' && p.tier !== 'INSPECTION_ALERT') return false;
  if (value.type === 'alert_created') return p.type_part_id === null || Number.isInteger(p.type_part_id);
  return value.type === 'work_order_created' && typeof p.status === 'string';
}

// Same-origin HttpOnly session. The caller disposes on logout, scope change or unmount.
export function subscribeLiveEvents(receive: (event: LiveEvent) => void): () => void {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = protocol + '//' + location.host + '/api/v1/ws/live';
  let stopped = false;
  let socket: WebSocket | undefined;
  let timer: number | undefined;
  let delay = 1000;
  function retry() {
    if (stopped) return;
    timer = window.setTimeout(connect, delay);
    delay = Math.min(delay * 2, 30000);
  }
  function connect() {
    if (stopped) return;
    try { socket = new WebSocket(url); } catch { retry(); return; }
    socket.onopen = () => { delay = 1000; };
    socket.onmessage = ({ data }) => {
      if (stopped || typeof data !== 'string') return;
      let message: unknown;
      try { message = JSON.parse(data); } catch { return; }
      if (isLiveEvent(message)) receive(message);
    };
    socket.onclose = ({ code }) => {
      if (![1000, 4401, 4403].includes(code)) retry();
    };
  }
  connect();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    socket?.close();
  };
}
