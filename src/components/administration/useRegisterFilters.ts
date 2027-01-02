import { useSearchParams } from 'react-router-dom';
import type { Asset } from '@/api/assets';
import { useOptions } from '@/api/administration';

export function useRegisterFilters(defaults: Record<string, string> = {}) {
  const [params, setParams] = useSearchParams();
  const assets = useOptions<Asset>('assets');
  const query = new URLSearchParams(defaults);
  for (const key of ['plant_id', 'asset_id', 'tier', 'page', 'status', 'q', 'response']) {
    if (params.has(key)) query.set(key, params.get(key) || '');
  }
  query.set('page_size', '10');
  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (key !== 'page') next.delete('page');
    if (key === 'plant_id') next.delete('asset_id');
    if (value || defaults[key]) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  }
  return { assets, query, change };
}
