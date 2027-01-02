import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useResource, type Asset } from '@/api/assets';
import { mutate, useAction, useOptions, type Plant, type MachineType } from '@/api/administration';
import { Button } from '@/components/ui/button';
import { RequestState } from '@/components/assets/RequestState';
import { PageHeader } from '@/components/layout/PageHeader';
import { ActionLink, Confirm, Feedback, Field, Panel, Select, Status } from './Controls';
import { Register } from './Register';
import { ScopedDocuments } from './ScopedDocuments';

const base = '/administration/assets';

export function AssetManager() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const plants = useOptions<Plant>('plants');
  const types = useOptions<MachineType>('asset-types');
  const detail = useResource<Asset>(id && id !== 'new' ? 'assets/' + id : null);
  if (!plants.data) return <RequestState {...plants} />;
  if (!types.data) return <RequestState {...types} />;
  if (!id) return <Register<Asset> title="Assets" api="assets" base={base} add="Register asset"
    active={a => a.status === 'active'} describe={a => [a.tag, a.asset_type_name, a.plant_name].join(' · ')}
    filters={<>{([['plant_id', 'Plant', plants.data], ['asset_type_id', 'Machine type', types.data]] as const).map(([key, label, items]) =>
      <Select key={key} label={label} value={params.get(key) ?? ''} onChange={e => {
        const next = new URLSearchParams(params);
        next.delete('page');
        if (e.target.value) next.set(key, e.target.value); else next.delete(key);
        setParams(next);
      }}><option value="">All</option>{items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</Select>)}</>} />;
  if (id !== 'new' && !detail.data) return <RequestState {...detail} />;
  return <AssetForm key={id} asset={detail.data} plants={plants.data} types={types.data}
    plantId={params.get('plant')} refresh={detail.refresh} />;
}

function AssetForm({ asset, plants, types, plantId, refresh }: {
  asset?: Asset; plants: Plant[]; types: MachineType[]; plantId: string | null; refresh: () => void;
}) {
  const navigate = useNavigate();
  const action = useAction();
  const activePlants = plants.filter(p => p.is_active);
  const [plant, setPlant] = useState(String(asset?.plant_id ?? plantId ?? (activePlants.length === 1 ? activePlants[0].id : '')));
  const [type, setType] = useState(String(asset?.asset_type_id ?? ''));
  const selectedPlant = plants.find(p => String(p.id) === plant);
  const selectedType = types.find(t => String(t.id) === type);
  const [tag, setTag] = useState(asset?.tag ?? '');
  const normalized = tag.trim().toUpperCase();
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(normalized), 250);
    return () => clearTimeout(timer);
  }, [normalized]);
  const check = useResource<{ available: boolean; tag: string }>(debounced && normalized === debounced ?
    'assets/check-tag?tag=' + encodeURIComponent(debounced) + (asset ? '&exclude_id=' + asset.id : '') : null);
  const path = asset ? 'assets/' + asset.id : 'assets';
  const active = asset?.status === 'active';
  function toggle() {
    void action.run(async () => {
      await mutate(path + (active ? '/deactivate' : '/reactivate'));
      refresh();
      return 'Asset status updated.';
    });
  }
  return <>
    <PageHeader eyebrow="Equipment register" title={asset?.name ?? 'Register asset'} actions={<>
      <ActionLink to={base}>All assets</ActionLink>
      {asset && <ActionLink to={'/assets/' + asset.id}>Open in Explorer</ActionLink>}
    </>} />
    <Panel title="Installation" actions={asset && <><Status active={active} />{active ?
      <Confirm disabled={action.busy} label="Deactivate asset" message={'Deactivate ' + asset.tag + '?'} accept={toggle} /> :
      <Button onClick={toggle} disabled={action.busy}>Reactivate asset</Button>}</>}>
      <form className="space-y-5" onSubmit={e => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(e.currentTarget));
        void action.run(async () => {
          if (!selectedPlant || (!selectedPlant.is_active && selectedPlant.id !== asset?.plant_id)) throw new Error('Choose an active plant.');
          if (!asset && !selectedType?.is_active) throw new Error('Choose an active machine type.');
          if (!normalized || check.data?.available === false) throw new Error('Choose a unique asset tag.');
          const saved = await mutate<Asset>(path, asset ? 'PATCH' : 'POST', {
            ...values, tag: normalized, installed_on: values.installed_on || null,
            ...(asset?.plant_id === Number(plant) ? {} : { plant_id: Number(plant) }),
            ...(asset ? {} : { asset_type_id: Number(type) }),
          });
          navigate('/assets/' + saved.id, { replace: true, state: { notice: asset ? 'Asset updated.' : 'Asset registered.' } });
        });
      }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Plant" required value={plant} onChange={e => setPlant(e.target.value)}>
            <option value="">Choose a plant</option>{plants.map(p => <option key={p.id} disabled={!p.is_active} value={p.id}>{p.name}{!p.is_active ? ' (inactive)' : ''}</option>)}
          </Select>
          <Select label="Machine type" required disabled={!!asset} value={type} onChange={e => setType(e.target.value)}>
            <option value="">Choose a machine type</option>{types.map(t => <option key={t.id} disabled={!t.is_active} value={t.id}>{t.name} · {t.code}{!t.is_active ? ' (inactive)' : ''}</option>)}
          </Select>
          <Field label="Asset name" name="name" defaultValue={asset?.name} required minLength={2} maxLength={160} />
          <div className="min-w-0 space-y-1">
            <Field label="Asset tag" required value={tag} onChange={e => setTag(e.target.value)} maxLength={64} />
            {normalized && <p role="status" className={'text-xs ' + (check.data?.available === false ? 'text-danger' : 'text-ink-muted')}>
              {check.error ? 'Availability check unavailable. The server checks again on save.' : !check.data ? 'Checking tag…' : check.data.available ? 'Tag available' : 'Tag already in use'}
            </p>}
          </div>
          <Field label="Serial number" name="serial_no" defaultValue={asset?.serial_no ?? ''} maxLength={120} />
          <Field label="Installation date" type="date" name="installed_on" defaultValue={asset?.installed_on ?? ''} />
          <Field label="Equipment notes" name="notes" defaultValue={asset?.notes ?? ''} maxLength={2000} />
        </div>
        <p className="text-xs leading-5 text-ink-muted">Plant location · {selectedPlant?.location || 'Unspecified'}<br />
          {selectedType && 'Illustrative model · ' + selectedType.model_key}
          {!asset && ' · Registered assets start active.'}</p>
        {(!activePlants.length || !types.some(t => t.is_active)) && !asset &&
          <p role="alert">An active plant and machine type are required.</p>}
        <Feedback {...action} />
        <Button type="submit" disabled={action.busy || check.data?.available === false}>{asset ? 'Save asset' : 'Register asset'}</Button>
      </form>
    </Panel>
    {asset && <ScopedDocuments scope="asset" id={asset.id} write />}
  </>;
}
