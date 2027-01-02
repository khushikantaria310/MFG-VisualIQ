import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, Focus, Eye, EyeOff, Scan } from 'lucide-react';
import { canManage, useSession } from '@/api/auth';
import { useResource, type AssetDetail, type Components } from '@/api/assets';
import { MachineViewer } from '@/components/MachineViewer';
import { ComponentTree } from '@/components/assets/ComponentTree';
import { ComponentMetadataPanel, Documents, Fields, Rules } from '@/components/assets/ComponentMetadataPanel';
import { RequestState } from '@/components/assets/RequestState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';

const tabs = ['Overview', 'Rules', 'Documents', 'Details'];

export default function AssetDetailPage() {
  const { id } = useParams();
  const { state, search } = useLocation();
  return <div className="space-y-3">
    <Link className="inline-flex items-center gap-2 text-xs text-accent" to={'/assets' + (state?.search ? '?' + state.search : '')}><ArrowLeft size={14} />Asset Explorer</Link>
    {id && /^[1-9]\d*$/.test(id) ? <Workspace key={id + search} id={id} /> : <p role="alert">Asset not found.</p>}
  </div>;
}

function Workspace({ id }: { id: string; }) {
  const user = useSession()?.data;
  const location = useLocation();
  const initial = new URLSearchParams(location.search).get('component');
  const detail = useResource<AssetDetail>('assets/' + id);
  const components = useResource<Components>('assets/' + id + '/components');
  const [tab, setTab] = useState(0);
  const [choice, setSelected] = useState<string | null>();
  const [isolated, setIsolated] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [explode, setExplode] = useState(initial ? 1 : 0);
  const [treeVersion, setTreeVersion] = useState(0);
  const asset = detail.data;
  if (!asset) return <RequestState error={detail.error} retry={() => { detail.retry(); components.retry(); }} />;
  const parts = components.data?.items ?? [];
  const selected = choice === undefined ? parts.find(p => p.component_id === initial)?.component_id ?? null : choice;
  const part = parts.find(p => p.component_id === selected);
  function restore() { setIsolated(null); setHidden({}); }
  function select(next: string | null) {
    setSelected(next);
    if (!next) { setIsolated(null); return; }
    const parent = parts.find(p => p.component_id === next)?.parent_component_id;
    setHidden(previous => previous[next] ? { ...previous, [next]: false } : previous);
    if (parent && explode < .95) setIsolated(next);
    else if (isolated && isolated !== parent && isolated !== next) setIsolated(null);
  }
  const labels = Object.fromEntries(parts.map(p => [p.component_id, p.label]));
  return <>
    {location.state?.notice && <p role="status" className="text-sm text-success">{location.state.notice}</p>}
    {initial && components.data && !parts.some(p => p.component_id === initial) && <p role="alert">Component unavailable on this machine.</p>}
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">{asset.name}</h1>
      <span className="font-mono text-xs text-accent">{asset.tag}</span>
      <span className="text-sm text-ink-muted">{asset.plant_name}</span>
      <Badge variant={asset.status === 'active' ? 'success' : 'default'}>{asset.status}</Badge>
      {asset.is_demo && <Badge variant="demo">Demo</Badge>}
      <div className="ml-auto flex flex-wrap gap-2">
        {canManage(user) && <Link className={buttonVariants({variant:'secondary',size:'sm'})}
          to={'/administration/rules/new?asset=' + id + (part ? '&part=' + part.id : '')}>Add rule</Link>}
        {(!user || user.role === 'plant_admin' || user.role === 'technician') && <Link
          to={`/maintenance?asset=${asset.id}${selected ? `&component=${encodeURIComponent(selected)}` : ''}`}
          className={buttonVariants({ variant: 'secondary', size: 'sm' })}
        >
          Create maintenance draft
        </Link>}
        <Link
          to={`/copilot?asset=${asset.id}${selected ? `&component=${encodeURIComponent(selected)}` : ''}`}
          className={buttonVariants({ variant: 'secondary', size: 'sm' })}
        >
          Open in Copilot
        </Link>
      </div>
    </header>
    <div role="tablist" aria-label="Asset sections" className="flex gap-4 border-b border-line text-[13px] sm:gap-7 sm:text-sm">
      {tabs.map((name, i) => <button key={name} role="tab" id={'tab-' + i} aria-controls="asset-panel" aria-selected={tab === i} tabIndex={tab === i ? 0 : -1}
        className="border-b-2 border-transparent py-2 text-ink-muted aria-selected:border-accent aria-selected:text-accent"
        onClick={() => setTab(i)} onKeyDown={e => {
          const index = ({ ArrowLeft: (i + 3) % 4, ArrowRight: (i + 1) % 4, Home: 0, End: 3 } as Record<string, number>)[e.key];
          if (index !== undefined) { e.preventDefault(); setTab(index); document.getElementById('tab-' + index)?.focus(); }
        }}>{name}</button>)}
    </div>
    <div id="asset-panel" role="tabpanel" aria-labelledby={'tab-' + tab} className="pt-2">
      {tab === 0 && (!components.data ? <RequestState error={components.error} retry={components.retry} /> :
        <div className="grid min-w-0 gap-4 md:grid-cols-[190px_minmax(0,1fr)] xl:grid-cols-[190px_minmax(0,1fr)_210px] 2xl:grid-cols-[215px_minmax(0,1fr)_240px]">
          <ComponentTree key={treeVersion} nodes={components.data.tree} selected={selected} hidden={hidden} onSelect={select} />
          <section aria-label="3D inspection" className="order-first min-w-0 space-y-2 md:order-none">
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="secondary" disabled={!part} aria-pressed={!!isolated} onClick={() => { if (isolated && part?.parent_component_id) setExplode(1); setIsolated(isolated ? null : selected); }}><Focus size={14} />{isolated ? 'Exit isolate' : 'Isolate'}</Button>
              <Button size="sm" variant="secondary" disabled={!part} onClick={() => { if (selected) { setHidden({ ...hidden, [selected]: true }); select(null); } }}><EyeOff size={14} />Hide</Button>
              <Button size="sm" variant="ghost" onClick={() => { restore(); if (part?.parent_component_id) setExplode(1); }}><Eye size={14} />Show all</Button>
              <Button size="sm" variant="ghost" disabled={!part} onClick={() => select(null)}><Scan size={14} />Clear</Button>
            </div>
            <MachineViewer modelKey={asset.model_key} modelUrl={asset.model_url} parts={parts} partLabels={labels}
              height="clamp(285px, 100dvh - 445px, 650px)" selected={selected} isolated={isolated} hidden={hidden}
              explode={explode} onExplodeChange={value => {
                setExplode(value);
                if (part?.parent_component_id && value < .95) setIsolated(part.component_id);
              }} onResetView={() => { restore(); setTreeVersion(v => v + 1); }}
              onSelect={next => { select(next); setTreeVersion(v => v + 1); }} />
            <p className="text-center text-xs text-ink-muted">Drag to orbit · Scroll to zoom · Right-drag to pan</p>
          </section>
          <div className="min-w-0 border-line md:col-span-2 md:border-t md:pt-4 xl:col-span-1 xl:border-t-0 xl:pt-0">
            <ComponentMetadataPanel asset={asset} part={part} parts={parts} />
          </div>
        </div>)}
      {tab === 1 && <Rules items={asset.rules} />}
      {tab === 2 && <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
        <section><h2 className="mb-3 font-medium">Asset type & components</h2><Documents items={asset.documents} /></section>
        <section><h2 className="mb-3 font-medium">Asset instance</h2><Documents items={asset.machine_documents} /></section>
        <section><h2 className="mb-3 font-medium">Plant</h2><Documents items={asset.plant_documents} /></section>
      </div>}
      {tab === 3 && <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
        <Fields values={{ 'Asset type': asset.asset_type_name, Manufacturer: asset.manufacturer, Model: asset.model, 'Serial number': asset.serial_no, 'Installation date': asset.installed_on }} />
        <Fields values={{ Plant: asset.plant_name, 'Plant code': asset.plant_code, Location: asset.location, Notes: asset.notes, 'Rated specifications': asset.rated_specs }} />
        <section><h2 className="mb-3 font-medium">Configured metric ranges</h2>
          {asset.metrics.length ? <Fields values={Object.fromEntries(asset.metrics.map(m => [m.label, m.min_value + ' – ' + m.max_value + ' ' + m.unit]))} /> : <p>Not provided</p>}
        </section>
      </div>}
    </div>
  </>;
}
