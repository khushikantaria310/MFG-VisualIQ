import { useCallback, useEffect, useState } from 'react';

export interface Asset {
  id: number;
  name: string;
  tag: string;
  plant_id: number;
  plant_name: string;
  plant_code: string;
  asset_type_id: number;
  asset_type_name: string;
  model_key: string;
  model_url: string | null;
  model: string | null;
  status: string;
  is_demo: boolean;
  manufacturer: string | null;
  serial_no: string | null;
  installed_on: string | null;
  location: string | null;
  notes: string | null;
  rules_count: number;
}
export interface Part {
  id: number;
  component_id: string;
  parent_component_id: string | null;
  label: string;
  explode_vector: [number, number, number];
  function: string | null;
  material: string | null;
  notes: string | null;
}
export interface TreeNode extends Part { children: TreeNode[]; }
export interface Components { items: Part[]; tree: TreeNode[]; }
export interface DocumentItem {
  id: number;
  title: string;
  file_name: string;
  scope: string;
  part_label: string | null;
  kind: string;
}
export interface Rule {
  id: number;
  name: string;
  response: string;
  part_label: string | null;
  is_enabled: boolean;
  summary_sentence: string;
  match: string;
  conditions: { id: number; metric_key: string; operator: string; value: number; value_to: number | null; duration_seconds: number | null; }[];
}
export interface Links { rules: Rule[]; documents: DocumentItem[]; }
export interface AssetDetail extends Asset, Links {
  machine_documents: DocumentItem[];
  plant_documents: DocumentItem[];
  rated_specs: Record<string, unknown> | null;
  metrics: { key: string; label: string; unit: string; min_value: number; max_value: number; }[];
}
export interface AssetPage { items: Asset[]; total: number; page: number; page_size: number; }

export class ApiError extends Error {
  constructor(public status: number, public code?: string, public detail?: string, public fields?: Record<string,string>) {
    super(status === 401 ? 'Sign in to access assets.' : status === 403 ?
      (code === 'forbidden_plant' ? 'This plant is outside your assigned scope.' : 'Insufficient permissions.') :
      status === 404 ? 'Resource not found.' : status === 422 ? 'Check the supplied values and try again.' :
        status >= 500 ? 'The server could not complete this request.' : 'Unable to complete this request.');
  }
}
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api/v1/' + path, { ...init, credentials: 'include' });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (response.status === 401 && !path.startsWith('auth/') && !init?.signal?.aborted) {
      window.dispatchEvent(new Event('visualiq:unauthorized'));
    }
    throw new ApiError(response.status, body?.code, body?.message, body?.fields);
  }
  return response.status === 204 ? undefined as T : response.json();
}

// Results are bound to a path and attempt even if the transport ignores abort.
export function useResource<T>(path: string | null) {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion(v => v + 1), []);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ path: string; attempt: number; data?: T; error?: Error; }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const signal = controller.signal;
    request<T>(path, { signal }).then(data => {
      if (!signal.aborted) setResult({ path, attempt, data });
    }, error => {
      if (!signal.aborted) setResult({ path, attempt, error });
    });
    return () => controller.abort();
  }, [path, attempt, version]);
  const current = result?.path === path && result?.attempt === attempt ? result : undefined;
  const retry = useCallback(() => setAttempt(a => a + 1), []);
  return { data: current?.data, error: current?.error, retry, refresh, attempt };
}

// Only the scoped list endpoint is available to every role.
export async function filterOptions(signal: AbortSignal) {
  const plants = new Map<number, string>(), types = new Map<number, string>(), models = new Map<string, string>();
  for (let page = 1; ; page++) {
    const response = await request<AssetPage>('assets?page_size=100&page=' + page, { signal });
    for (const a of response.items) {
      plants.set(a.plant_id, a.plant_name);
      types.set(a.asset_type_id, a.asset_type_name);
      models.set(a.model_key, a.model || a.model_key);
    }
    if (!response.items.length || page * response.page_size >= response.total) break;
  }
  return { plants, types, models };
}
