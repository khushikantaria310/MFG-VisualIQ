import { ApiError, request, useResource } from '@/api/assets';

export type IngestionStatus = 'pending' | 'processing' | 'ready' | 'failed';
export type ApprovalStatus = 'approved' | 'draft' | 'archived';
export type KnowledgeScope = 'plant' | 'asset' | 'part' | 'asset_type';
export type Provenance = 'real_public' | 'synthetic';

export interface KnowledgeDocument {
  id: number;
  org_id: number;
  asset_type_id: number | null;
  type_part_id: number | null;
  plant_id: number | null;
  asset_id: number | null;
  scope: KnowledgeScope;
  part_label: string | null;
  component_id: string | null;
  title: string;
  kind: string;
  file_name: string;
  size_bytes: number;
  status: IngestionStatus;
  error_message: string | null;
  revision: string;
  approval_status: ApprovalStatus;
  provenance: Provenance;
  uploaded_by: number | null;
  uploaded_by_name: string | null;
  uploaded_at: string;
}

export interface KnowledgeDocumentPage {
  items: KnowledgeDocument[];
  total: number;
  page: number;
  page_size: number;
}

export interface KnowledgeCitation {
  chunk_id: number;
  document_id: number;
  chunk_index: number;
  document_title: string;
  scope: KnowledgeScope;
  revision: string;
  provenance: Provenance;
  approval_status: 'approved';
  page: number | null;
  section: string | null;
  excerpt: string;
  score: number | null;
}

export interface KnowledgeSearchResponse {
  query: string;
  results: KnowledgeCitation[];
  total: number;
  retrieval_mode: string;
}

export interface CurrentUser {
  id: number;
  org_id: number;
  plant_id: number | null;
  email: string;
  full_name: string;
  role: 'admin' | 'plant_admin' | 'technician' | 'approver';
}

export interface PlantOption {
  id: number;
  name: string;
  code: string;
}

export interface AssetOption {
  id: number;
  name: string;
  tag: string;
  plant_id: number;
}

export interface TypeOption {
  id: number;
  name: string;
  code: string;
}

export interface PartOption {
  id: number;
  label: string;
  component_id: string;
}

export interface KnowledgeOptions {
  plants: PlantOption[];
  assets: AssetOption[];
  types: TypeOption[];
}

export const PROVENANCE_LABELS: Record<Provenance, string> = {
  real_public: 'Public source document',
  synthetic: 'Synthetic demo document',
};

export function useCurrentUser() {
  return useResource<CurrentUser>('auth/me');
}

export function useKnowledgeDocuments(pageSize = 100) {
  return useResource<KnowledgeDocumentPage>(`knowledge/documents?page_size=${pageSize}`);
}

export async function loadKnowledgeOptions(): Promise<KnowledgeOptions> {
  const [plantsResponse, typesResponse] = await Promise.all([
    request<{ items: PlantOption[]; total: number; page_size: number }>('plants?page_size=100'),
    request<{ items: TypeOption[]; total: number; page_size: number }>('asset-types?page_size=100'),
  ]);
  const assets: AssetOption[] = [];
  for (let page = 1; ; page++) {
    const response = await request<{
      items: (AssetOption & { plant_id: number })[];
      total: number;
      page_size: number;
    }>(`assets?page_size=100&page=${page}`);
    assets.push(...response.items);
    if (!response.items.length || page * response.page_size >= response.total) break;
  }
  return { plants: plantsResponse.items, assets, types: typesResponse.items };
}

export async function loadTypeParts(typeId: number): Promise<PartOption[]> {
  const detail = await request<{ parts: PartOption[] }>(`asset-types/${typeId}`);
  return detail.parts;
}

export function uploadKnowledgeDocument(form: FormData) {
  return request<KnowledgeDocument>('knowledge/documents', { method: 'POST', body: form });
}

export async function deleteKnowledgeDocument(docId: number): Promise<void> {
  const response = await fetch(`/api/v1/knowledge/documents/${docId}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body?.code);
  }
}

export function searchKnowledge(query: string, signal?: AbortSignal) {
  return request<KnowledgeSearchResponse>(
    `knowledge/search?q=${encodeURIComponent(query)}&limit=10`,
    { signal },
  );
}

export function knowledgeErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Sign in to manage or search knowledge documents.';
    if (error.status === 403) {
      return error.code === 'forbidden_plant'
        ? 'This plant is outside your assigned scope.'
        : 'This action requires an Admin or Plant Admin role.';
    }
    if (error.status === 413) return 'The file is larger than the 25 MB limit.';
    if (error.status === 422) return 'Check the document details, target, and file, then try again.';
    if (error.status === 404) return 'The selected item could not be found.';
    return error.message;
  }
  return 'Backend offline or unreachable.';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}
