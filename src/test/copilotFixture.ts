import type {
  AgentStepOut,
  CopilotChatResult,
  CopilotContextOut,
  CopilotRunOut,
} from '@/api/copilot';
import { knowledgeCitation } from '@/test/knowledgeFixture';

export function copilotContextFixture(
  overrides: Partial<CopilotContextOut> = {},
): CopilotContextOut {
  return {
    asset_id: 3,
    asset_name: 'NIS Pump',
    asset_tag: 'NIS-01',
    plant_id: 1,
    type_part_id: 2,
    component_id: 'impeller',
    component_label: 'Impeller',
    ...overrides,
  };
}

export function copilotResponse(
  overrides: Partial<CopilotChatResult> = {},
): CopilotChatResult {
  return {
    run_id: 'a'.repeat(32),
    mode: 'local_deterministic',
    mode_label: 'Local demo AI mode',
    provider: 'local-deterministic',
    grounded: true,
    abstained: false,
    answer:
      'Based on approved local documents: Inspect the drive-end bearing every 4000 operating hours. [1]',
    citations: [knowledgeCitation()],
    sections: {
      sourced_facts: ['Inspect the drive-end bearing every 4000 operating hours. [1]'],
      hypotheses: [
        'The retrieved excerpts do not confirm a root cause; any cause not stated in the cited documents remains unverified.',
      ],
      suggested_actions: ['Replace the bearing if clearance exceeds the limit. [1]'],
    },
    follow_ups: ['What safety precautions apply?', 'What is the inspection interval?'],
    context: null,
    ...overrides,
  };
}

export function agentStepFixture(
  overrides: Partial<AgentStepOut> = {},
): AgentStepOut {
  return {
    key: 'knowledge_retrieval',
    title: 'Knowledge Retrieval',
    status: 'completed',
    simulated_duration_ms: 120,
    duration_label: 'Simulated duration — 120 ms (demo)',
    summary: 'Retrieved 1 approved excerpt(s) within scope.',
    source_refs: ['chunk:55'],
    sources: [knowledgeCitation()],
    ...overrides,
  };
}

export function copilotRunFixture(
  overrides: Partial<CopilotRunOut> = {},
): CopilotRunOut {
  const response = copilotResponse();
  const citation = knowledgeCitation();
  return {
    run_id: response.run_id,
    mode: response.mode,
    mode_label: response.mode_label,
    provider: response.provider,
    simulated: true,
    bounded: true,
    created_at: '2027-01-01T10:05:00Z',
    message: 'How often should I inspect the bearing?',
    grounded: response.grounded,
    abstained: response.abstained,
    answer: response.answer,
    citations: response.citations,
    sections: response.sections,
    follow_ups: response.follow_ups,
    context: null,
    steps: [
      agentStepFixture({
        key: 'asset_context',
        title: 'Asset Context',
        status: 'skipped',
        simulated_duration_ms: 0,
        duration_label: 'Simulated duration — 0 ms (demo)',
        summary: 'No asset or component context supplied; context step skipped.',
        source_refs: [],
        sources: [],
      }),
      agentStepFixture({
        key: 'knowledge_retrieval',
        title: 'Knowledge Retrieval',
        status: 'completed',
        source_refs: ['chunk:55'],
        sources: [citation],
      }),
      agentStepFixture({
        key: 'diagnostic_assistant',
        title: 'Diagnostic Assistant',
        status: 'completed',
        simulated_duration_ms: 160,
        duration_label: 'Simulated duration — 160 ms (demo)',
        summary: 'Generated grounded answer with 1 citation(s).',
        source_refs: ['chunk:55'],
        sources: [citation],
      }),
      agentStepFixture({
        key: 'parts_lookup',
        title: 'Parts Lookup',
        status: 'skipped',
        simulated_duration_ms: 0,
        duration_label: 'Simulated duration — 0 ms (demo)',
        summary: 'No asset or component context supplied; parts lookup skipped.',
        source_refs: [],
        sources: [],
      }),
      agentStepFixture({
        key: 'maintenance_draft',
        title: 'Maintenance Draft',
        status: 'completed',
        simulated_duration_ms: 90,
        duration_label: 'Simulated duration — 90 ms (demo)',
        summary:
          "Draft suggestion for human review: prepare a maintenance request for 'How often should I inspect the bearing?' (no work order was created).",
        source_refs: ['chunk:55'],
        sources: [citation],
      }),
    ],
    ...overrides,
  };
}
