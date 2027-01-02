type Tier = 'EMERGENCY_4H' | 'WARNING_24H_AUTO' | 'INSPECTION_ALERT';
type Item = { id: number; asset_id: number; title: string };
export type LiveEvent =
  | { type: 'telemetry_point'; payload: { asset_id: number; asset_tag: string; ts: string;
      metrics: Record<string, number>; is_injected: boolean } }
  | { type: 'alert_created'; payload: Item & { type_part_id: number | null; tier: Tier } }
  | { type: 'work_order_created'; payload: Item & { tier: Tier; status: string } }
  | { type: 'work_order_updated'; payload: Item & { status: string } };

export type LiveConnectionStatus =
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'offline'
  | 'unavailable'
  | 'unauthorized';

export interface LiveEventSubscriptionOptions {
  onStatus?: (status: LiveConnectionStatus) => void;
}

const TIER_LABELS: Record<Tier, string> = {
  EMERGENCY_4H: 'Emergency',
  WARNING_24H_AUTO: 'Warning',
  INSPECTION_ALERT: 'Inspection alert',
};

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

export function liveEventSummary(event: LiveEvent) {
  if (event.type === 'telemetry_point') {
    const p = event.payload;
    const metricText = Object.entries(p.metrics)
      .map(([key, value]) => `${key} ${value}`)
      .join(', ');
    return `${p.asset_tag} telemetry${metricText ? ` (${metricText})` : ''}${p.is_injected ? ' · injected demo point' : ''}`;
  }
  if (event.type === 'alert_created') {
    const p = event.payload;
    return `Alert #${p.id} · ${p.title} · ${TIER_LABELS[p.tier]}`;
  }
  if (event.type === 'work_order_created') {
    const p = event.payload;
    return `Work order #${p.id} created · ${p.title} · ${p.status}`;
  }
  const p = event.payload;
  const title = p.status === 'PENDING_APPROVAL' ? p.title : p.title.replace(/^\[Approval Needed\]\s*/, '');
  return `Work order #${p.id} updated · ${title} · ${p.status}`;
}

export function liveEventRoute(event: LiveEvent) {
  if (event.type === 'work_order_created' || event.type === 'work_order_updated') {
    return `/maintenance?order=${event.payload.id}`;
  }
  if (event.type === 'alert_created') {
    return '/maintenance?queue=alerts&asset_id='+event.payload.asset_id+'&tier='+event.payload.tier;
  }
  return `/assets/${event.payload.asset_id}`;
}

// Same-origin HttpOnly session. The caller disposes on logout, scope change or unmount.
export function subscribeLiveEvents(
  receive: (event: LiveEvent) => void,
  options: LiveEventSubscriptionOptions = {},
): () => void {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = protocol + '//' + location.host + '/api/v1/ws/live';
  let stopped = false;
  let socket: WebSocket | undefined;
  let timer: number | undefined;
  let delay = 1000;

  function notify(status: LiveConnectionStatus) {
    if (!stopped) options.onStatus?.(status);
  }

  if (typeof WebSocket === 'undefined') {
    notify('unavailable');
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }

  function retry() {
    if (stopped) return;
    timer = window.setTimeout(connect, delay);
    delay = Math.min(delay * 2, 30000);
  }
  function connect() {
    if (stopped) return;
    notify('connecting');
    try {
      socket = new WebSocket(url);
    } catch {
      notify('reconnecting');
      retry();
      return;
    }
    socket.onopen = () => {
      delay = 1000;
      notify('live');
    };
    socket.onmessage = ({ data }) => {
      if (stopped || typeof data !== 'string') return;
      let message: unknown;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      if (isLiveEvent(message)) receive(message);
    };
    socket.onclose = ({ code }) => {
      if (stopped) return;
      if (code === 4401 || code === 4403) {
        notify('unauthorized');
        return;
      }
      if (code === 1000) {
        notify('offline');
        return;
      }
      notify('reconnecting');
      retry();
    };
  }
  connect();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    socket?.close();
  };
}
