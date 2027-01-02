import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { useResource } from '@/api/assets';
import type { Page } from '@/api/administration';
import { RequestState } from '@/components/assets/RequestState';
import { PageHeader } from '@/components/layout/PageHeader';
import { ActionLink, Field, Pager, Select, Status } from './Controls';

export function Register<T extends { id: number; name: string }>({ title, api, base, add, describe, active, filters }: {
  title: string; api: string; base: string; add?: string; describe: (item: T) => ReactNode;
  active: (item: T) => boolean; filters?: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const query = new URLSearchParams(params);
  query.set('page_size', '12');
  const rows = useResource<Page<T>>(api + '?' + query);
  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (key !== 'page') next.delete('page');
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  }
  return <>
    <PageHeader eyebrow="Administration" title={title} actions={add && <ActionLink primary to={base + '/new'}>{add}</ActionLink>} />
    <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Field label="Search" placeholder={'Search ' + title.toLowerCase()} type="search" value={params.get('q') ?? ''}
        onChange={e => change('q', e.target.value)} />
      <Select label="Status" value={params.get('status') ?? ''} onChange={e => change('status', e.target.value)}>
        <option value="">All statuses</option>
        {['active', 'inactive'].map(s => <option key={s} value={s}>{s === 'active' ? 'Active' : 'Inactive'}</option>)}
      </Select>
      {filters}
    </div>
    {!rows.data ? <RequestState {...rows} /> : <>
      <div className="divide-y divide-line rounded-xl border border-line bg-panel">
        {!rows.data.items.length && <p className="p-5 text-sm text-ink-muted">No matching records.</p>}
        {rows.data.items.map(item => <Link key={item.id} to={base + '/' + item.id}
          className="flex flex-wrap items-center gap-3 rounded-lg px-4 py-4 text-sm hover:bg-panel-strong sm:px-5">
          <div className="min-w-0 flex-[1_1_12rem]"><strong>{item.name}</strong>
            <div className="mt-1 text-xs leading-5 text-ink-muted">{describe(item)}</div>
          </div>
          <Status active={active(item)} /><ArrowUpRight size={16} className="text-accent" />
        </Link>)}
      </div>
      <Pager data={rows.data} change={page => change('page', String(page))} />
    </>}
  </>;
}
