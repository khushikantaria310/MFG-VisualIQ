import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Search } from 'lucide-react';
import { canManage, useSession } from '@/api/auth';
import { buttonVariants } from '@/components/ui/button-variants';
import { filterOptions, useResource, type AssetPage } from '@/api/assets';
import { RequestState } from '@/components/assets/RequestState';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const filters = ['plant_id', 'asset_type_id', 'model_key', 'status'] as const;
const names = ['Plant', 'Asset type', 'Model', 'Status'];
type Options = Awaited<ReturnType<typeof filterOptions>>;

export default function AssetsPage() {
  const manager = canManage(useSession()?.data);
  const [params, setParams] = useSearchParams();
  const [term, setTerm] = useState(params.get('q') ?? '');
  useEffect(() => {
    if (term === (params.get('q') ?? '')) return;
    const timer = setTimeout(() => {
      const next = new URLSearchParams(params);
      if (term) next.set('q', term);
      else next.delete('q');
      next.delete('page');
      setParams(next, { replace: true });
    }, 300);
    return () => clearTimeout(timer);
  }, [term, params, setParams]);
  const query = new URLSearchParams();
  for (const key of [...filters, 'q', 'page', 'page_size']) if (params.get(key)) query.set(key, params.get(key)!);
  const { data, error, retry } = useResource<AssetPage>('assets?' + query);
  const [options, setOptions] = useState<Options>();
  const [optionError, setOptionError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const ready = !!data;
  useEffect(() => {
    if (!ready || options) return;
    const c = new AbortController();
    filterOptions(c.signal).then(o => { if (!c.signal.aborted) setOptions(o); }, () => {
      if (!c.signal.aborted) setOptionError(true);
    });
    return () => c.abort();
  }, [ready, options, attempt]);
  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  }
  const choices = [options?.plants, options?.types, options?.models, new Map([['active', 'Active'], ['inactive', 'Inactive']])];
  return <div className="space-y-5">
    <PageHeader eyebrow="Equipment register" title="Asset Explorer" actions={<>{data && <Badge variant="info">{data.total} assets</Badge>}{manager && <Link className={buttonVariants()} to="/administration/assets/new">Register asset</Link>}</>} />
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div className="relative sm:col-span-2 xl:col-span-3">
        <Search className="absolute top-3 left-3 text-ink-muted" size={16} />
        <Input className="pl-9" aria-label="Search assets" value={term}
          placeholder="Name, tag or serial number" onChange={e => setTerm(e.target.value)} />
      </div>
      <Button variant="secondary" onClick={() => { setTerm(''); setParams({}); }}>Clear filters</Button>
      {filters.map((key, i) => <select key={key} aria-label={names[i]} className="h-10 min-w-0 rounded-lg border border-line bg-canvas-raised px-3 text-sm"
        value={params.get(key) ?? ''} onChange={e => change(key, e.target.value)}>
        <option value="">{names[i]} · All</option>
        {choices[i] && [...choices[i]!].map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select>)}

    </div>
    {optionError && ready && !options && <Button variant="secondary" onClick={() => { setOptionError(false); setAttempt(a => a + 1); }}>Retry filter options</Button>}
    {!data ? <RequestState error={error} retry={() => { setOptions(undefined); retry(); }} /> : <>
      {!data.items.length ? <p role="status">No assets found. Try clearing the filters.</p> :
        <div className="overflow-hidden rounded-xl border border-line bg-panel">
          <div className="hidden grid-cols-[2fr_1.4fr_1.4fr_1fr_20px] gap-4 bg-canvas-raised px-5 py-3 text-xs font-medium text-ink-muted xl:grid">
            <span>Asset / Tag</span><span>Model</span><span>Plant / Location</span><span>Status</span>
          </div>
          {data.items.map(a => <Link key={a.id} to={'/assets/' + a.id} state={{ search: params.toString() }}
            className="grid items-center gap-3 border-t border-line px-5 py-5 text-sm transition-colors hover:bg-panel-strong focus-visible:outline-offset-[-3px] sm:grid-cols-2 xl:grid-cols-[2fr_1.4fr_1.4fr_1fr_20px] xl:gap-4">
            <div className="min-w-0 wrap-anywhere"><strong>{a.name}</strong><div className="mt-1 font-mono text-xs text-accent">{a.tag}</div></div>
            <div className="wrap-anywhere">{a.model || a.model_key}<p className="mt-1 text-xs text-ink-muted">{a.serial_no}</p></div>
            <div>{a.plant_name}<p className="mt-1 text-xs text-ink-muted">{a.location || 'Location unavailable'}</p></div>
            <div className="flex flex-wrap gap-1"><Badge variant={a.status === 'active' ? 'success' : 'default'}>{a.status}</Badge>{a.is_demo && <Badge variant="demo">Demo</Badge>}</div>
            <ArrowUpRight size={17} className="hidden text-accent xl:block" />
          </Link>)}
        </div>}
      <div className="flex flex-wrap items-center justify-end gap-3 text-xs">
        <select className="rounded border border-line bg-panel p-2" aria-label="Rows per page" value={data.page_size} onChange={e => change('page_size', e.target.value)}>
          {[10, 20, 50, 100].map(n => <option key={n} value={n}>{n} rows</option>)}
        </select>
        Page {data.page} of {Math.max(1, Math.ceil(data.total / data.page_size))}
        <Button size="sm" variant="secondary" disabled={data.page <= 1} onClick={() => change('page', String(data.page - 1))}>Previous</Button>
        <Button size="sm" variant="secondary" disabled={data.page * data.page_size >= data.total} onClick={() => change('page', String(data.page + 1))}>Next</Button>
      </div>
    </>}
  </div>;
}
