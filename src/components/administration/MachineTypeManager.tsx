import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useResource } from '@/api/assets';
import { mutate, useAction, type MachineType, type Model, type TypeDetail } from '@/api/administration';
import { RequestState } from '@/components/assets/RequestState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Register } from './Register';
import { ActionLink, Confirm, Feedback, Field, Panel, Select, Status } from './Controls';
import { ComponentEditor } from './ComponentEditor';
import { MetricEditor } from './MetricEditor';
import { ScopedDocuments } from './ScopedDocuments';
import { hierarchyError, metricError } from './validation';

const base = '/administration/machine-types';

export function MachineTypeManager({ admin }: { admin: boolean }) {
  const { id } = useParams();
  const models = useResource<Model[]>(id ? 'asset-models' : null);
  const detail = useResource<TypeDetail>(id && id !== 'new' ? 'asset-types/' + id : null);
  if (!id) return <Register<MachineType> title="Machine Types" base={base} api="asset-types" add={admin ? 'Add machine type' : undefined}
    active={t => t.is_active} describe={t => [t.code, t.category, t.parts_count + ' components', t.active_assets_count + ' active assets'].join(' · ')} />;
  if (id === 'new' && !admin) return <p role="alert">Only an Admin can create machine types.</p>;
  if (!models.data) return <RequestState {...models} />;
  if (id !== 'new' && !detail.data) return <RequestState {...detail} />;
  return <TypeForm key={id} type={detail.data} models={models.data} admin={admin} refresh={detail.refresh} />;
}

function TypeForm({ type, models, admin, refresh }: { type?: TypeDetail; models: Model[]; admin: boolean; refresh: () => void }) {
  const [key, setKey] = useState(type?.model_key ?? models[0]?.model_key);
  const model = models.find(m => m.model_key === key);
  const action = useAction();
  const navigate = useNavigate();
  const path = type ? 'asset-types/' + type.id : 'asset-types';
  function toggle() {
    void action.run(async () => {
      await mutate(path + (type?.is_active ? '/deactivate' : '/reactivate'));
      refresh();
      return 'Machine type status updated.';
    });
  }
  if (!model) return <p role="alert">No compatible model available.</p>;
  return <>
    <PageHeader eyebrow="Machine types" title={type?.name ?? 'New machine type'} actions={<>
      <ActionLink to={base}>All types</ActionLink>{type && <Status active={type.is_active} />}</>} />
    {!admin && <p className="text-sm text-ink-muted">Read-only organization catalog. Only an Admin can change machine types.</p>}
    <Panel title="Machine specification" actions={type && admin && (type.is_active ?
      <Confirm label="Deactivate type" disabled={action.busy} accept={toggle} message={'Deactivate ' + type.name + ' for new installations?'} /> :
      <Button onClick={toggle} disabled={action.busy}>Reactivate type</Button>)}>
      <form className="space-y-4" onSubmit={e => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(e.currentTarget));
        void action.run(async () => {
          const error = !type && (hierarchyError(model.parts, model) || metricError(model.default_metrics));
          if (error) throw new Error(error);
          const saved = await mutate<TypeDetail>(path, type ? 'PATCH' : 'POST', type ? values : {
            ...values, model_key: key, parts: model.parts, metrics: model.default_metrics,
          });
          if (type) refresh(); else navigate(base + '/' + saved.id, { replace: true, state: { notice: 'Machine type created.' } });
          return 'Machine type saved.';
        });
      }}>
        <fieldset disabled={!admin || action.busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <Select label="Illustrative model" value={key} disabled={!!type} onChange={e => setKey(e.target.value)}>
            {models.map(m => <option key={m.model_key} value={m.model_key}>{m.name}</option>)}
          </Select>
          <Field label="Machine type name" name="name" defaultValue={type?.name} required minLength={2} maxLength={160} />
          <Field label="Type code" name="code" defaultValue={type?.code} required maxLength={64} readOnly={type?.code === model.code} />
          <Field key={key} label="Category" name="category" defaultValue={type?.category ?? model.category} required minLength={2} maxLength={120} />
          <Field label="Description" name="description" defaultValue={type?.description ?? ''} maxLength={2000} />
        </fieldset>
        <p className="text-xs text-ink-muted">{type?.code === model.code ? 'Demo model code is fixed. ' : ''}
          {model.parts.length} mapped components · Illustrative demo geometry - not engineering CAD</p>
        {!type && <p className="text-sm text-ink-muted">Inherits {model.default_metrics.length} metrics. Edit components and metrics after creation.</p>}
        <Feedback {...action} />
        {admin && <Button disabled={action.busy} type="submit">{type ? 'Save machine type' : 'Create machine type'}</Button>}
      </form>
    </Panel>
    {type && <>
      <ComponentEditor {...{ type, model, admin, refresh }} />
      <MetricEditor {...{ type, admin, refresh }} />
      <ScopedDocuments scope="asset_type" parts={type.parts} id={type.id} write={admin} />
    </>}
  </>;
}
