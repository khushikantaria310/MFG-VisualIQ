import { useEffect, useRef, useState } from 'react';
import { ApiError, request, type Asset, type AssetDetail, type Part, type Rule } from './assets';

export interface Page<T> { items: T[]; page: number; page_size: number; total: number }
export interface CatalogItem { id: number; name: string; code: string; is_active: boolean }
export interface Plant extends CatalogItem {
  location: string | null; asset_count: number; documents_count: number;
}
export interface PlantDetail extends Plant { assets: Asset[]; rules_summary: Record<string, number> }
export type Metric = AssetDetail['metrics'][number];
export interface Model {
  model_key: string; code: string; name: string; category: string; description: string;
  parts: Omit<Part, 'id' | 'function' | 'material' | 'notes'>[]; default_metrics: Metric[];
}
export interface MachineType extends CatalogItem {
  category: string; description: string | null; model_key: string; model_url: string | null;
  parts_count: number; active_assets_count: number;
}
export interface TypeDetail extends MachineType { parts: Part[]; metrics: Metric[] }
export interface RuleDetail extends Rule {
  asset_id: number; asset_tag: string; asset_name: string; type_part_id: number | null;
  sla_hours: number | null; auto_approve_hours: number | null; notify_roles: string[];
}

export function mutate<T = void>(path: string, method = 'POST', body?: unknown) {
  return request<T>(path, {
    method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function run(task: () => Promise<string | void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      setNotice(await task() || '');
    } catch (err) {
      if (err instanceof ApiError) {
        const fields = Object.entries(err.fields ?? {}).map(([name, message]) => name + ' — ' + message);
        setError(fields.join(' · ') || err.detail || err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Request failed. Try again.');
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return { run, busy, error, notice };
}

// Selectors must also include records beyond the first page.
export function useOptions<T>(path: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ path: string; data?: T[]; error?: Error }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const { signal } = controller;
    const base = path + (path.includes('?') ? '&' : '?') + 'page_size=100&page=';
    async function read() {
      const items: T[] = [];
      for (let page = 1; ; ++page) {
        const response = await request<Page<T>>(base + page, { signal });
        items.push(...response.items);
        if (!response.items.length || items.length >= response.total) return items;
      }
    }
    read().then(data => {
      if (!signal.aborted) setResult({ path, data });
    }, error => {
      if (!signal.aborted) setResult({ path, error });
    });
    return () => controller.abort();
  }, [path, attempt]);
  return { ...(result?.path === path ? result : {}), retry: () => setAttempt(a => a + 1) };
}
