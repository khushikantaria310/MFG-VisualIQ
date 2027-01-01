import type { CopilotChatResult, CopilotContextOut } from '@/api/copilot';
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
