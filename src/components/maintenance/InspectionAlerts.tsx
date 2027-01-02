import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useResource } from '@/api/assets';
import { useAction, mutate, type Page } from '@/api/administration';
import { WORK_ORDER_TIER_LABELS, type WorkOrderTier } from '@/api/maintenance';
import { useLiveEvents } from '@/app/liveEventsContext';
import { RequestState } from '@/components/assets/RequestState';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ActionLink, Confirm, Feedback, Pager, Panel, Select } from '@/components/administration/Controls';
import { useRegisterFilters } from '@/components/administration/useRegisterFilters';
import { EquipmentFilters } from '@/components/administration/EquipmentFilters';

interface Alert {
  id: number; title: string; summary: string; tier: WorkOrderTier; status: string; created_at: string;
  asset_id: number; asset_tag: string; component_id: string | null; part_label: string | null;
  metrics_snapshot: Record<string, number> | null; work_order_id: number | null;
}

export function InspectionAlerts() {
  const filters = useRegisterFilters({ tier: 'INSPECTION_ALERT' });
  const { query, change } = filters;
  const rows = useResource<Page<Alert>>('alerts?' + query);
  const action = useAction();
  const navigate = useNavigate();
  const { latest, status } = useLiveEvents();
  const refresh = rows.refresh;
  useEffect(() => {
    if (latest && latest.type !== 'telemetry_point') refresh();
  }, [latest, refresh]);
  useEffect(() => {
    // Dismissal has no WebSocket event. Reconcile other sessions and reconnects.
    if (status === 'live') refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => window.clearInterval(timer);
  }, [refresh, status]);
  return <section className="min-w-0 space-y-4 wrap-anywhere" aria-label="Inspection alerts">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-semibold">Inspection Alerts</h2>
      <Button variant="secondary" onClick={refresh}>Refresh alerts</Button>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <EquipmentFilters {...filters} />
      <Select label="Tier" value={query.get('tier') ?? ''} onChange={e => change('tier', e.target.value)}>
        <option value="">All tiers</option>
        {Object.entries(WORK_ORDER_TIER_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </Select>
      <Select label="Alert status" value={query.get('status') ?? ''} onChange={e => change('status', e.target.value)}>
        <option value="">All statuses</option><option value="OPEN">Open</option><option value="RAISED_WO">Work order raised</option>
        <option value="DISMISSED">Dismissed</option><option value="ACKNOWLEDGED">Acknowledged</option>
      </Select>
    </div>
    <Feedback {...action} />
    {!rows.data ? <RequestState {...rows} /> : <>
      {!rows.data.items.length && <p className="text-sm text-ink-muted">No alerts match this view.</p>}
      {rows.data.items.map(a => {
        const eligible = a.tier === 'INSPECTION_ALERT' && a.status === 'OPEN' && !a.work_order_id;
        const link = '/assets/' + a.asset_id + (a.component_id ? '?component=' + encodeURIComponent(a.component_id) : '');
        const path = 'alerts/' + a.id;
        return <Panel key={a.id} title={'#' + a.id + ' · ' + a.title} actions={<Badge variant={a.status === 'OPEN' ? 'demo' : 'outline'}>{a.status.replaceAll('_', ' ')}</Badge>}>
          <div className="space-y-1 text-sm text-ink-muted">
            <p>{WORK_ORDER_TIER_LABELS[a.tier]} · {new Date(a.created_at).toLocaleString()}</p>
            <p>{a.summary}</p>
          </div>
          <dl className="flex flex-wrap gap-x-6 gap-y-2">
            {Object.entries(a.metrics_snapshot ?? {}).map(([k, v]) => <div key={k}>
              <dt className="text-xs text-ink-muted">{k.replaceAll('_', ' ')}</dt>
              <dd className="font-mono text-sm">{v}</dd>
            </div>)}
          </dl>
          {!eligible && !a.work_order_id && <p className="text-xs text-ink-muted">Only open inspection alerts can be converted.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <ActionLink to={link}>{a.asset_tag} · {a.part_label || 'Open asset'}</ActionLink>
            {a.work_order_id && <ActionLink to={'/maintenance?order=' + a.work_order_id}>Work order #{a.work_order_id}</ActionLink>}
            {eligible && <Button size="sm" disabled={action.busy} onClick={() => void action.run(async () => {
              try {
                const result = await mutate<{ work_order_id: number }>(path + '/raise-work-order');
                navigate('/maintenance?order=' + result.work_order_id);
              } finally { refresh(); }
            })}>Raise work order</Button>}
            {['OPEN', 'RAISED_WO'].includes(a.status) && <Confirm label="Dismiss alert" disabled={action.busy}
              message={'Dismiss alert #' + a.id + '? Any linked work order stays unchanged.'}
              accept={() => void action.run(async () => {
                try { await mutate(path + '/dismiss'); return 'Alert #' + a.id + ' dismissed.'; }
                finally { refresh(); }
              })} />}
          </div>
        </Panel>;
      })}
      <Pager data={rows.data} change={page => change('page', String(page))} />
    </>}
  </section>;
}
