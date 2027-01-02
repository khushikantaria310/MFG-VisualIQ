import { Link, useNavigate, useParams } from 'react-router-dom';
import { useResource } from '@/api/assets';
import { mutate, useAction, type Plant, type PlantDetail } from '@/api/administration';
import { RequestState } from '@/components/assets/RequestState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { ActionLink, Confirm, Feedback, Field, Panel, Status } from './Controls';
import { Register } from './Register';
import { ScopedDocuments } from './ScopedDocuments';

const base = '/administration/plants';

export function PlantManager({ admin }: { admin: boolean }) {
  const { id } = useParams();
  const detail = useResource<PlantDetail>(id && id !== 'new' ? 'plants/' + id : null);
  if (!id) return <Register<Plant> title="Plants" api="plants" base={base} add={admin ? 'Add plant' : undefined}
    describe={p => [p.code, p.location, p.asset_count + ' assets', p.documents_count + ' documents'].filter(Boolean).join(' · ')}
    active={p => p.is_active} />;
  if (id === 'new' && !admin) return <p role="alert">Only an Admin can create plants.</p>;
  if (id !== 'new' && !detail.data) return <RequestState {...detail} />;
  return <PlantForm key={id} plant={detail.data} admin={admin} refresh={detail.refresh} />;
}

function PlantForm({ plant, admin, refresh }: { plant?: PlantDetail; admin: boolean; refresh: () => void }) {
  const action = useAction();
  const navigate = useNavigate();
  const path = plant ? 'plants/' + plant.id : 'plants';
  function toggle() {
    void action.run(async () => {
      await mutate(path + (plant?.is_active ? '/deactivate' : '/reactivate'));
      refresh();
      return 'Plant status updated.';
    });
  }
  return <>
    <PageHeader eyebrow="Plants" title={plant?.name ?? 'New plant'}
      actions={<><ActionLink to={base}>All plants</ActionLink>{plant && <Status active={plant.is_active} />}</>} />
    <Panel title="Plant information" actions={admin && plant && (plant.is_active ?
      <Confirm label="Deactivate plant" message={'Deactivate ' + plant.name + '? New installations will be unavailable.'} accept={toggle} disabled={action.busy} /> :
      <Button disabled={action.busy} onClick={toggle}>Reactivate plant</Button>)}>
      <form onSubmit={e => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(e.currentTarget));
        void action.run(async () => {
          const result = await mutate<Plant>(path, plant ? 'PATCH' : 'POST', values);
          if (plant) refresh(); else navigate(base + '/' + result.id, { replace: true, state: { notice: 'Plant created.' } });
          return 'Plant saved.';
        });
      }}>
        <fieldset disabled={!admin || action.busy} className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Plant name" name="name" required minLength={2} maxLength={160} defaultValue={plant?.name} />
          <Field label="Plant code" name="code" required maxLength={64} defaultValue={plant?.code} />
          <Field label="Location" name="location" maxLength={255} defaultValue={plant?.location ?? ''} />
        </fieldset>
        {admin ? <Button className="mt-4" type="submit" disabled={action.busy}>{plant ? 'Save plant' : 'Create plant'}</Button> :
          <p className="mt-3 text-xs text-ink-muted">Only an Admin can change plant information.</p>}
      </form>
      <Feedback {...action} />
    </Panel>
    {plant && <>
      <Panel title={'Installed assets · ' + plant.assets.length} actions={plant.is_active &&
        <ActionLink to={'/administration/assets/new?plant=' + plant.id}>Register asset</ActionLink>}>
        {!plant.assets.length && <p className="text-sm text-ink-muted">No assets registered.</p>}
        {plant.assets.map(a => <Link className="block text-sm text-accent" key={a.id} to={'/assets/' + a.id}>{a.tag} · {a.name}</Link>)}
      </Panel>
      <ScopedDocuments scope="plant" id={plant.id} write />
    </>}
  </>;
}
