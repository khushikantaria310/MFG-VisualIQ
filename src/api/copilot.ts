import { ApiError, request, useResource } from '@/api/assets';
import type { KnowledgeCitation, Provenance } from '@/api/knowledge';

export interface CopilotContextOut {
  asset_id: number | null;
  asset_name: string | null;
  asset_tag: string | null;
  plant_id: number | null;
  type_part_id: number | null;
  component_id: string | null;
  component_label: string | null;
}

export interface CopilotSections {
  sourced_facts: string[];
  hypotheses: string[];
  suggested_actions: string[];
}

export interface CopilotChatResult {
  run_id: string;
  mode: 'local_deterministic';
  mode_label: string;
  provider: string;
  grounded: boolean;
  abstained: boolean;
  answer: string;
  citations: KnowledgeCitation[];
  sections: CopilotSections;
  follow_ups: string[];
  context: CopilotContextOut | null;
}

export interface CopilotChatPayload {
  message: string;
  asset_id?: number;
  type_part_id?: number;
  component_id?: string;
  top_k?: number;
}

export interface CopilotAsset {
  id: number;
  name: string;
  tag: string;
  model_key: string;
  asset_type_id: number;
  plant_id: number;
}

export interface CopilotPart {
  id: number;
  component_id: string;
  label: string;
  parent_component_id: string | null;
}

export function askCopilot(payload: CopilotChatPayload) {
  return request<CopilotChatResult>('copilot/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function useCopilotAssets() {
  return useResource<{ items: CopilotAsset[]; total: number; page: number; page_size: number }>(
    'assets?page_size=100',
  );
}

export function useCopilotComponents(assetId: number | null) {
  return useResource<{ items: CopilotPart[] }>(
    assetId ? `assets/${assetId}/components` : null,
  );
}

export function copilotErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Sign in to use the Copilot.';
    if (error.status === 403) {
      return error.code === 'forbidden_plant'
        ? 'This plant is outside your assigned scope.'
        : 'You do not have permission to use this Copilot request.';
    }
    if (error.status === 404) return 'The selected asset or component could not be found.';
    if (error.status === 422) return 'Check the question and selected context, then try again.';
    return error.message;
  }
  return 'Backend offline or unreachable.';
}

export type { KnowledgeCitation, Provenance };
