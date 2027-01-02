import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useResource, type Asset, type AssetDetail, type Part } from '@/api/assets';
import { mutate, useAction, useOptions, type RuleDetail } from '@/api/administration';
import { RequestState } from '@/components/assets/RequestState';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/layout/PageHeader';
import { ActionLink, Feedback, Field, Panel, Select } from './Controls';

const operators = new Map([['gt', 'exceeds'], ['gte', 'is at least'], ['lt', 'is below'], ['lte', 'is at most'], ['eq', 'equals'], ['between', 'is between']]);
const empty = { metric_key: '', operator: 'gt', value: '', value_to: '', duration_seconds: '0' };
const base = '/administration/rules';

export function RuleBuilder({ rule }: { rule?: RuleDetail }) {
  const [params] = useSearchParams();
  const assets = useOptions<Asset>('assets');
  const [asset, setAsset] = useState(String(rule?.asset_id ?? params.get('asset') ?? ''));
  const [part, setPart] = useState(String(rule?.type_part_id ?? params.get('part') ?? ''));
  const detail = useResource<AssetDetail & { parts: Part[] }>(asset ? 'assets/' + asset : null);
  const metrics = detail.data?.metrics ?? [];
  const [rows, setRows] = useState(() => rule?.conditions.map(c => ({
    metric_key: c.metric_key, operator: c.operator, value: String(c.value), value_to: String(c.value_to ?? ''),
    duration_seconds: String(c.duration_seconds ?? 0),
  })) ?? [empty]);
  const [match, setMatch] = useState(rule?.match ?? 'all');
  const [tier, setTier] = useState(rule?.response ?? 'emergency');
  const [sla, setSla] = useState(String(rule?.sla_hours ?? 4));
  const [delay, setDelay] = useState(String(rule?.auto_approve_hours ?? 24));
  const action = useAction();
  const navigate = useNavigate();
  function update(index: number, values: Partial<typeof empty>) {
    setRows(rows.map((row, i) => index === i ? { ...row, ...values } : row));
  }
  if (!assets.data) return <RequestState {...assets} />;
  const summary = rows.map(row => {
    const metric = metrics.find(m => m.key === row.metric_key);
    return (metric?.label || 'Metric') + ' ' + operators.get(row.operator) + ' ' + (row.value || '…') +
      (row.operator === 'between' ? ' and ' + (row.value_to || '…') : '') + ' ' + (metric?.unit ?? '') +
      (Number(row.duration_seconds) > 0 ? ' for ' + row.duration_seconds + ' s' : '');
  }).join(match === 'all' ? ' and ' : ' or ');
  const outcome = tier === 'emergency' ? 'open an emergency order immediately with a ' + sla + ' h SLA' :
    tier === 'workorder' ? 'request approval, automatically approve after ' + delay + ' h if pending, then allow 24 h for completion' :
      'raise an inspection alert only. An authorized user may convert it to a work order';
  return <>
    <PageHeader eyebrow="Monitoring" title={rule ? 'Edit rule' : 'Create rule'} actions={<ActionLink to={base}>All rules</ActionLink>} />
    <form className="space-y-4" onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      void action.run(async () => {
        if (!detail.data || !rows.length) throw new Error('Choose an asset and add conditions.');
        if (part && !detail.data.parts.some(p => String(p.id) === part)) throw new Error('Choose a component of this machine.');
        const conditions = rows.map((row, i) => {
          const metric = metrics.find(m => m.key === row.metric_key);
          const value = Number(row.value);
          const end = row.operator === 'between' ? Number(row.value_to) : null;
          if (!metric || !row.value.trim() || !Number.isFinite(value) || value < metric.min_value || value > metric.max_value ||
            (end !== null && (!row.value_to.trim() || !Number.isFinite(end) || end <= value || end > metric.max_value))) {
            throw new Error('Condition ' + (i + 1) + ' needs valid thresholds in increasing order within the metric range.');
          }
          return { ...row, value, value_to: end, duration_seconds: Number(row.duration_seconds) };
        });
        const notify_roles = data.getAll('notify');
        if (tier === 'inspection' && !notify_roles.length) throw new Error('Select at least one inspection role.');
        const saved = await mutate<RuleDetail>(rule ? 'rules/' + rule.id : 'rules', rule ? 'PUT' : 'POST', {
          asset_id: Number(asset), type_part_id: part ? Number(part) : null, name: data.get('name'), is_enabled: data.has('enabled'),
          match, response: tier, sla_hours: tier === 'emergency' ? Number(sla) : null,
          auto_approve_hours: tier === 'workorder' ? Number(delay) : null, notify_roles, conditions,
        });
        navigate(base + '?asset_id=' + saved.asset_id, { state: { notice: 'Rule saved.' } });
      });
    }}>
      <Panel title="Monitoring target">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Rule name" required minLength={2} maxLength={200} name="name" defaultValue={rule?.name} />
          <Select label="Asset" required value={asset} onChange={e => { setAsset(e.target.value); setPart(''); setRows([empty]); }}>
            <option value="">Select equipment</option>
            {assets.data.map(a => <option key={a.id} value={a.id}>{a.tag} · {a.name} · {a.plant_name}</option>)}
          </Select>
          <Select label="Component" value={part} disabled={!detail.data} onChange={e => setPart(e.target.value)}>
            <option value="">Whole machine</option>
            {detail.data?.parts.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </Select>
        </div>
        {asset && !detail.data && <RequestState {...detail} />}
        <label className="flex items-center gap-2 text-sm"><input name="enabled" type="checkbox" defaultChecked={rule?.is_enabled ?? true} />Enable rule</label>
      </Panel>
      <Panel title="Conditions" actions={<Button variant="secondary" size="sm" onClick={() => setRows([...rows, empty])}>Add condition</Button>}>
        <div className="max-w-xs"><Select label="Match" value={match} onChange={e => setMatch(e.target.value)}>
          <option value="all">All conditions (AND)</option><option value="any">Any condition (OR)</option>
        </Select></div>
        {detail.data && metrics.length === 0 && <p role="alert">Configure machine type metrics first.</p>}
        {rows.map((row, i) => {
          const m = metrics.find(x => x.key === row.metric_key);
          return <fieldset key={i} className="min-w-0 rounded-lg border border-line p-3">
            <legend className="px-2 text-xs font-semibold text-accent">Condition {i + 1}</legend>
            <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1.5fr_1fr_1fr_1fr_1fr]">
              <Select label="Metric" required value={row.metric_key} onChange={e => update(i, { metric_key: e.target.value, value: '', value_to: '' })}>
                <option value="">Choose metric</option>{metrics.map(x => <option key={x.key} value={x.key}>{x.label} ({x.unit})</option>)}
              </Select>
              <Select label="Operator" value={row.operator} onChange={e => update(i, { operator: e.target.value })}>
                {[...operators].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </Select>
              <Field label="Threshold" type="number" step="any" required min={m?.min_value} max={m?.max_value} value={row.value} onChange={e => update(i, { value: e.target.value })} />
              {row.operator === 'between' && <Field label="Upper bound" type="number" step="any" required min={m?.min_value} max={m?.max_value}
                value={row.value_to} onChange={e => update(i, { value_to: e.target.value })} />}
              <Field label="Duration (s)" required type="number" min={0} max={2147483647} value={row.duration_seconds} onChange={e => update(i, { duration_seconds: e.target.value })} />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span>{m && 'Range ' + m.min_value + ' – ' + m.max_value + ' ' + m.unit}</span>
              {rows.length > 1 && <Button size="sm" variant="ghost" onClick={() => setRows(rows.filter((_, n) => i !== n))}>Remove condition</Button>}
            </div>
          </fieldset>;
        })}
        <p className="text-xs text-ink-muted">Fixed cooldown · 60 seconds</p>
      </Panel>
      <Panel title="Response and SLA">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Response tier" value={tier} onChange={e => setTier(e.target.value)}>
            <option value="emergency">Emergency</option><option value="workorder">Warning</option><option value="inspection">Inspection</option>
          </Select>
          {tier === 'emergency' ? <Field label="Emergency SLA (1–4 hours)" type="number" required min={1} max={4} value={sla} onChange={e => setSla(e.target.value)} /> :
            tier === 'workorder' ? <Field label="Automatic approval delay (1–72 hours)" type="number" required min={1} max={72} value={delay} onChange={e => setDelay(e.target.value)} /> :
              <fieldset className="flex min-w-0 flex-wrap gap-3 text-sm"><legend className="mb-2 text-xs text-ink-muted">Inspection roles</legend>
                {['technician', 'approver', 'plant_admin', 'admin'].map(r => <label key={r} className="flex items-center gap-2">
                  <input type="checkbox" name="notify" value={r} defaultChecked={(rule?.response === 'inspection' ? rule.notify_roles : ['technician', 'approver']).includes(r)} />{r.replace('_', ' ')}
                </label>)}
              </fieldset>}
        </div>
        <p className="rounded-lg border border-accent/20 bg-accent/5 p-4 text-sm leading-6" aria-live="polite">
          When {summary} on {detail.data?.parts.find(p => String(p.id) === part)?.label || 'the whole machine'} ({detail.data?.tag || 'choose an asset'}), {outcome}.
        </p>
        <Feedback {...action} />
        <Button type="submit" disabled={action.busy || !metrics.length}>Save rule</Button>
      </Panel>
    </form>
  </>;
}
