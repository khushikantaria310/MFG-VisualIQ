import { useParams } from 'react-router-dom';
import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { RequestState } from '@/components/assets/RequestState';
import { useResource } from '@/api/assets';
import { useAction, mutate, type Page, type RuleDetail } from '@/api/administration';
import { ActionLink, Confirm, Feedback, Field, Pager, Panel, Select, Status } from './Controls';
import { EquipmentFilters } from './EquipmentFilters';
import { useRegisterFilters } from './useRegisterFilters';
import { RuleBuilder } from './RuleBuilder';

const base = '/administration/rules';

export function RuleManager() {
  const { id } = useParams();
  const rule = useResource<RuleDetail>(id && id !== 'new' ? 'rules/' + id : null);
  if (!id) return <Rules />;
  if (id !== 'new' && !rule.data) return <RequestState {...rule} />;
  return <RuleBuilder key={id} rule={rule.data} />;
}

interface Simulation {
  point: { metrics: Record<string, number> }; alerts_created: { id: number }[]; work_orders_created: { id: number }[];
}

function Rules() {
  const filters = useRegisterFilters();
  const { query, change } = filters;
  const rows = useResource<Page<RuleDetail>>('rules?' + query);
  const action = useAction();
  const [simulation, setSimulation] = useState<Simulation>();
  function update(id: number, method: string, suffix: string, message: string, body?: unknown) {
    void action.run(async () => {
      await mutate('rules/' + id + suffix, method, body);
      rows.refresh();
      return message;
    });
  }
  return <>
    <PageHeader eyebrow="Administration" title="Rules" actions={<ActionLink primary to={base + '/new'}>Create rule</ActionLink>} />
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <Field label="Search" type="search" value={query.get('q') ?? ''} onChange={e => change('q', e.target.value)} />
      <EquipmentFilters {...filters} />
      <Select label="Response" value={query.get('response') ?? ''} onChange={e => change('response', e.target.value)}>
        <option value="">All tiers</option><option value="emergency">Emergency</option>
        <option value="workorder">Warning</option><option value="inspection">Inspection</option>
      </Select>
      <Select label="Status" value={query.get('status') ?? ''} onChange={e => change('status', e.target.value)}>
        <option value="">All statuses</option><option value="enabled">Enabled</option><option value="disabled">Disabled</option>
      </Select>
    </div>
    <Feedback {...action} />
    {simulation && <Panel title="Last simulated sample">
      <p className="text-sm text-ink-muted">{Object.entries(simulation.point.metrics).map(([k, v]) => k + ' ' + v).join(' · ')}</p>
      <div className="flex flex-wrap gap-2">
        {simulation.work_orders_created.map(w => <ActionLink key={w.id} to={'/maintenance?order=' + w.id}>Work order #{w.id}</ActionLink>)}
        {simulation.alerts_created.length > 0 && <ActionLink to="/administration/alerts?tier=">Review alerts</ActionLink>}
      </div>
    </Panel>}
    {!rows.data ? <RequestState {...rows} /> : <>
      {!rows.data.items.length && <p>No matching rules.</p>}
      {rows.data.items.map(r => <Panel key={r.id} title={r.name} actions={<Status active={r.is_enabled} />}>
        <p className="text-xs font-medium text-accent">{r.asset_tag} · {r.part_label || 'Whole machine'} · {r.response === 'workorder' ? 'Warning' : r.response}</p>
        <p className="text-sm leading-6 text-ink-muted">{r.summary_sentence}</p>
        <div className="flex flex-wrap gap-2">
          <ActionLink to={base + '/' + r.id + '/edit'}>Edit rule</ActionLink>
          <Button disabled={action.busy} variant="secondary" size="sm" onClick={() => update(r.id, 'PATCH', '/enabled', 'Rule updated.', { is_enabled: !r.is_enabled })}>
            {r.is_enabled ? 'Disable' : 'Enable'}</Button>
          <Button disabled={action.busy} variant="secondary" size="sm" onClick={() => update(r.id, 'POST', '/duplicate', 'Rule duplicated.')}>Duplicate</Button>
          <Confirm disabled={action.busy} label="Delete rule" message={'Delete ' + r.name + '? Monitoring will stop and historical orders will lose this rule link.'}
            accept={() => update(r.id, 'DELETE', '', 'Rule deleted.')} />
        </div>
        {r.is_enabled && <details className="text-xs text-ink-muted">
          <summary className="cursor-pointer font-medium text-accent">Simulate a breach</summary>
          <p className="my-3">Demo data — not live plant telemetry. Injection skips duration and cooldown and evaluates all enabled rules on this asset.</p>
          <Button size="sm" variant="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
            setSimulation(undefined);
            const result = await mutate<Simulation>('telemetry/assets/' + r.asset_id + '/inject-fault', 'POST', { rule_id: r.id });
            setSimulation(result);
            window.scrollTo(0, 0);
            return 'Simulation recorded · ' + result.alerts_created.length + ' new alerts · ' + result.work_orders_created.length + ' new work orders';
          })}>Inject demo fault</Button>
        </details>}
      </Panel>)}
      <Pager data={rows.data} change={page => change('page', String(page))} />
    </>}
  </>;
}
