import type {
  KnowledgeCitation,
  KnowledgeDocument,
  KnowledgeOptions,
  KnowledgeSearchResponse,
} from '@/api/knowledge';

export function knowledgeDocument(
  overrides: Partial<KnowledgeDocument> = {},
): KnowledgeDocument {
  return {
    id: 10,
    org_id: 1,
    asset_type_id: null,
    type_part_id: null,
    plant_id: 1,
    asset_id: null,
    scope: 'plant',
    part_label: null,
    component_id: null,
    title: 'Pump bearing maintenance SOP',
    kind: 'sop',
    file_name: 'bearing-sop.md',
    size_bytes: 2048,
    status: 'ready',
    error_message: null,
    revision: '1.0',
    approval_status: 'approved',
    provenance: 'synthetic',
    uploaded_by: 1,
    uploaded_by_name: 'K4 Admin',
    uploaded_at: '2027-01-01T10:00:00Z',
    ...overrides,
  };
}

export function knowledgeCitation(
  overrides: Partial<KnowledgeCitation> = {},
): KnowledgeCitation {
  return {
    chunk_id: 55,
    document_id: 10,
    chunk_index: 0,
    document_title: 'Pump bearing maintenance SOP',
    scope: 'plant',
    revision: '1.0',
    provenance: 'synthetic',
    approval_status: 'approved',
    page: 1,
    section: 'Bearing Maintenance',
    excerpt: 'Inspect the drive-end bearing every 4000 operating hours.',
    score: 0.032,
    ...overrides,
  };
}

export function knowledgeSearchResponse(
  results: KnowledgeCitation[] = [knowledgeCitation()],
): KnowledgeSearchResponse {
  return {
    query: 'bearing interval',
    results,
    total: results.length,
    retrieval_mode: 'hybrid_rrf',
  };
}

export const knowledgeOptionsFixture: KnowledgeOptions = {
  plants: [{ id: 1, name: 'Main plant', code: 'MAIN' }],
  assets: [{ id: 3, name: 'NIS Pump', tag: 'NIS-01', plant_id: 1 }],
  types: [{ id: 2, name: 'NIS(F)50-32-160 (0.55)', code: 'NIS-50-32-160' }],
};
