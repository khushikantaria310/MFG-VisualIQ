import { useSession } from '@/api/auth';
import { RequestState } from '@/components/assets/RequestState';
import { Select } from './Controls';
import type { useRegisterFilters } from './useRegisterFilters';

export function EquipmentFilters({ assets, query, change }: ReturnType<typeof useRegisterFilters>) {
  const user = useSession()?.data;
  if (!assets.data) return <RequestState {...assets} />;
  const plants = new Map(assets.data.map(a => [a.plant_id, a.plant_name]));
  const plant = query.get('plant_id') || '';
  return <>
    {user?.role === 'admin' && <Select label="Plant" value={plant} onChange={e => change('plant_id', e.target.value)}>
      <option value="">All plants</option>
      {[...plants].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </Select>}
    <Select label="Asset" value={query.get('asset_id') || ''} onChange={e => change('asset_id', e.target.value)}>
      <option value="">All assets</option>
      {assets.data.filter(a => !plant || String(a.plant_id) === plant).map(a =>
        <option key={a.id} value={a.id}>{a.tag} · {a.name}</option>)}
    </Select>
  </>;
}
