import { useState } from 'react';
import { mutate, useAction, type TypeDetail } from '@/api/administration';
import { Button } from '@/components/ui/button';
import { Confirm, Feedback, Field, Panel } from './Controls';
import { metricError } from './validation';

export function MetricEditor({ type, admin, refresh }: { type: TypeDetail; admin: boolean; refresh: () => void }) {
  const [rows, setRows] = useState(() => type.metrics.map((m, index) => ({ ...m, index })));
  const action = useAction();
  return <Panel title="Metric catalog" actions={admin && <Button variant="secondary" size="sm" disabled={action.busy}
    onClick={() => setRows([...rows, { index: (rows.at(-1)?.index ?? -1) + 1, key: '', label: '', unit: '', min_value: 0, max_value: 100 }])}>Add metric</Button>}>
    <form className="space-y-4" onSubmit={e => {
      e.preventDefault();
      const fields = new FormData(e.currentTarget);
      const metrics = rows.map(({ index }) => {
        const value = (name: string) => String(fields.get(name + index)).trim();
        return { key: value('key'), label: value('label'), unit: value('unit'), min_value: Number(value('min')), max_value: Number(value('max')) };
      });
      void action.run(async () => {
        const error = metricError(metrics);
        if (error) throw new Error(error);
        await mutate('asset-types/' + type.id + '/metrics', 'PUT', metrics);
        refresh();
        return 'Metrics saved.';
      });
    }}>
      {rows.length === 0 && <p className="text-sm text-ink-muted">No metrics configured.</p>}
      {rows.map(m => <fieldset key={m.index} className="grid min-w-0 items-end gap-2 border-b border-line pb-4 sm:grid-cols-3 xl:grid-cols-[1fr_1fr_6rem_6rem_6rem_auto]" disabled={!admin || action.busy}>
        <Field label="Metric key" name={'key' + m.index} defaultValue={m.key} required maxLength={80} />
        <Field label="Label" name={'label' + m.index} defaultValue={m.label} required maxLength={120} />
        <Field label="Unit" name={'unit' + m.index} defaultValue={m.unit} required maxLength={32} />
        <Field label="Minimum" type="number" step="any" name={'min' + m.index} defaultValue={m.min_value} required />
        <Field label="Maximum" type="number" step="any" name={'max' + m.index} defaultValue={m.max_value} required />
        {admin && <Confirm label="Remove" message={'Remove ' + (m.key || 'this row') + ' from the metric list? Save metrics to apply.'}
          accept={() => setRows(rows.filter(row => row.index !== m.index))} />}
      </fieldset>)}
      <Feedback {...action} />
      {admin && <Button type="submit" disabled={action.busy}>Save metrics</Button>}
    </form>
  </Panel>;
}
