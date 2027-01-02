import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import type {
  CopilotAsset,
  CopilotChatResult,
  CopilotPart,
  CopilotRunOut,
} from '@/api/copilot';
import {
  agentStepFixture,
  copilotContextFixture,
  copilotResponse,
  copilotRunFixture,
} from '@/test/copilotFixture';
import { TracePanel } from '@/components/trace/TracePanel';
import CopilotPage from './CopilotPage';

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const assets: CopilotAsset[] = [
  {
    id: 3,
    name: 'NIS Pump',
    tag: 'NIS-01',
    model_key: 'nis_50_32_160',
    asset_type_id: 2,
    plant_id: 1,
  },
];
const parts: CopilotPart[] = [
  { id: 1, component_id: 'pumpVolute', label: 'Pump Volute', parent_component_id: null },
  { id: 2, component_id: 'impeller', label: 'Impeller', parent_component_id: 'pumpVolute' },
];

interface FetchOptions {
  chatResult?: CopilotChatResult | CopilotChatResult[];
  chatStatus?: number;
  chatCode?: string;
  assetsStatus?: number;
  traceResult?: CopilotRunOut;
  traceStatus?: number;
  traceCode?: string;
  traceHandler?: (
    runId: string,
    callIndex: number,
  ) => Promise<Response | undefined> | Response | undefined;
}

function setupFetch({
  chatResult = copilotResponse(),
  chatStatus = 200,
  chatCode = 'error',
  assetsStatus = 200,
  traceResult = copilotRunFixture(),
  traceStatus = 200,
  traceCode = 'error',
  traceHandler,
}: FetchOptions = {}) {
  const results = Array.isArray(chatResult) ? [...chatResult] : null;
  const postBodies: Record<string, unknown>[] = [];
  const traceCalls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.endsWith('/assets?page_size=100') && method === 'GET') {
      if (assetsStatus !== 200) return response({ code: 'error' }, assetsStatus);
      return response({ items: assets, total: assets.length, page: 1, page_size: 100 });
    }
    if (url.endsWith('/assets/3/components') && method === 'GET') {
      return response({ items: parts, tree: [] });
    }
    if (url.endsWith('/copilot/chat') && method === 'POST') {
      postBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      if (chatStatus !== 200) return response({ code: chatCode }, chatStatus);
      const result = results ? results.shift() ?? chatResult as CopilotChatResult : (chatResult as CopilotChatResult);
      return response(result);
    }
    const traceMatch = url.match(/\/copilot\/runs\/([^/?]+)$/);
    if (traceMatch && method === 'GET') {
      traceCalls.push(traceMatch[1]);
      if (traceHandler) {
        const custom = await traceHandler(traceMatch[1], traceCalls.length);
        if (custom) return custom;
      }
      if (traceStatus !== 200) {
        return response({ code: traceCode }, traceStatus);
      }
      return response(traceResult);
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, postBodies, traceCalls };
}

function renderPage() {
  return render(
    <MemoryRouter>
      <CopilotPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('hydrates asset and component context from deep-link query parameters', async () => {
  setupFetch();
  render(
    <MemoryRouter initialEntries={['/copilot?asset=3&component=impeller']}>
      <CopilotPage />
    </MemoryRouter>,
  );

  expect(await screen.findByLabelText('Asset context')).toHaveValue('3');
  await waitFor(() =>
    expect(screen.getByLabelText('Component context')).toHaveValue('impeller'),
  );
});

it('asks a grounded question, shows citations/sections/follow-ups, and submits follow-ups', async () => {
  const user = userEvent.setup();
  const { postBodies } = setupFetch({
    chatResult: [
      copilotResponse(),
      copilotResponse({
        answer: 'Second grounded answer about safety precautions. [1]',
      }),
    ],
  });
  renderPage();

  expect(
    await screen.findByRole('heading', { level: 1, name: 'Manufacturing Copilot' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('note', { name: 'Copilot honesty label' }),
  ).toHaveTextContent(/Answers use only approved/);
  expect(screen.getByText('No asset context — searching all visible approved documents.')).toBeInTheDocument();

  await user.type(
    screen.getByLabelText('Ask about maintenance evidence'),
    'How often should I inspect the bearing?',
  );
  await user.click(screen.getByRole('button', { name: 'Ask Copilot' }));

  const answer = await screen.findByRole('region', { name: 'Copilot answer' });
  expect(within(answer).getByText(/Based on approved local documents/)).toBeInTheDocument();
  expect(within(answer).getByText('Sourced facts')).toBeInTheDocument();
  expect(within(answer).getByText('Hypotheses')).toBeInTheDocument();
  expect(within(answer).getByText('Suggested actions')).toBeInTheDocument();
  expect(within(answer).getByText(/Local demo AI mode/)).toBeInTheDocument();
  expect(
    within(answer).getByText(/unverified/),
  ).toBeInTheDocument();
  const citation = within(answer).getByRole('article', { name: 'Citation 1' });
  expect(within(citation).getByText(/Pump bearing maintenance SOP/)).toBeInTheDocument();
  expect(within(citation).getByText('Synthetic demo document')).toBeInTheDocument();
  expect(within(citation).getByText(/Chunk #55/)).toBeInTheDocument();
  await user.click(within(citation).getByText('Source preview'));
  expect(
    within(citation).getByText('Inspect the drive-end bearing every 4000 operating hours.'),
  ).toBeInTheDocument();
  expect(
    within(citation).getByRole('link', { name: /Open source document/ }),
  ).toHaveAttribute('href', '/api/v1/documents/10/download');

  expect(postBodies[0]).toEqual({ message: 'How often should I inspect the bearing?' });

  await user.click(
    within(answer).getByRole('button', { name: 'What safety precautions apply?' }),
  );
  await waitFor(() => expect(postBodies).toHaveLength(2));
  expect(postBodies[1]).toEqual({ message: 'What safety precautions apply?' });
  expect(
    await screen.findByText('Second grounded answer about safety precautions. [1]'),
  ).toBeInTheDocument();
});

it('shows an explicit abstention without fabricated citations', async () => {
  const user = userEvent.setup();
  const abstentionAnswer =
    'I do not have approved evidence for that question in this workspace, so I cannot answer or provide citations.';
  setupFetch({
    chatResult: copilotResponse({
      grounded: false,
      abstained: true,
      answer: abstentionAnswer,
      citations: [],
      sections: { sourced_facts: [], hypotheses: [], suggested_actions: [] },
      follow_ups: [],
    }),
    traceResult: copilotRunFixture({
      grounded: false,
      abstained: true,
      answer: abstentionAnswer,
      citations: [],
      sections: { sourced_facts: [], hypotheses: [], suggested_actions: [] },
      follow_ups: [],
      steps: [
        agentStepFixture({
          key: 'knowledge_retrieval',
          title: 'Knowledge Retrieval',
          status: 'abstained',
          summary: 'No approved excerpt matched within scope.',
          source_refs: [],
          sources: [],
        }),
        agentStepFixture({
          key: 'diagnostic_assistant',
          title: 'Diagnostic Assistant',
          status: 'abstained',
          summary: 'No approved evidence matched; abstained with no citations.',
          source_refs: [],
          sources: [],
        }),
        agentStepFixture({
          key: 'maintenance_draft',
          title: 'Maintenance Draft',
          status: 'skipped',
          simulated_duration_ms: 0,
          duration_label: 'Simulated duration — 0 ms (demo)',
          summary: 'Abstained without approved evidence; no maintenance draft suggested.',
          source_refs: [],
          sources: [],
        }),
      ],
    }),
  });
  renderPage();

  await screen.findByRole('heading', { level: 1, name: 'Manufacturing Copilot' });
  await user.type(screen.getByLabelText('Ask about maintenance evidence'), 'unmatched question');
  await user.click(screen.getByRole('button', { name: 'Ask Copilot' }));

  const abstention = await screen.findByRole('note', { name: 'Copilot abstention' });
  expect(within(abstention).getByText(/do not have approved evidence/)).toBeInTheDocument();
  expect(
    within(abstention).getByText('No approved evidence — no citations generated.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('article', { name: 'Citation 1' })).not.toBeInTheDocument();
  expect(screen.queryByText('Sourced facts')).not.toBeInTheDocument();

  const trace = await screen.findByRole('region', { name: 'Bounded agent trace' });
  expect(within(trace).getByText('0 citations')).toBeInTheDocument();
  expect(within(trace).getAllByText('Abstained').length).toBeGreaterThan(0);
  expect(within(trace).getByText('Abstained without approved evidence; no maintenance draft suggested.')).toBeInTheDocument();
});

it('sends selected asset and component context', async () => {
  const user = userEvent.setup();
  const { postBodies } = setupFetch({
    chatResult: copilotWithContext(),
  });
  renderPage();

  await screen.findByRole('heading', { level: 1, name: 'Manufacturing Copilot' });
  await screen.findByRole('option', { name: 'NIS Pump (NIS-01)' });
  await user.selectOptions(screen.getByLabelText('Asset context'), '3');
  await screen.findByRole('option', { name: 'Impeller (impeller)' });
  await user.selectOptions(screen.getByLabelText('Component context'), 'impeller');
  expect(screen.getByText('NIS Pump · Impeller')).toBeInTheDocument();

  await user.type(screen.getByLabelText('Ask about maintenance evidence'), 'Question about impeller');
  await user.click(screen.getByRole('button', { name: 'Ask Copilot' }));

  const contextAnswer = await screen.findByRole('region', { name: 'Copilot answer' });
  expect(postBodies[0]).toEqual({
    message: 'Question about impeller',
    asset_id: 3,
    component_id: 'impeller',
    type_part_id: 2,
  });
  expect(contextAnswer).toHaveTextContent(/Run aaaaaaaa/);
  expect(screen.getAllByText(/NIS Pump · Impeller/).length).toBeGreaterThan(0);
});

function copilotWithContext() {
  return copilotResponse({ context: copilotContextFixture() });
}

it('surfaces scoped and validation errors safely', async () => {
  const user = userEvent.setup();
  setupFetch({ chatStatus: 401, chatCode: 'unauthorized' });
  renderPage();

  await screen.findByRole('heading', { level: 1, name: 'Manufacturing Copilot' });
  await user.type(screen.getByLabelText('Ask about maintenance evidence'), 'hello');
  await user.click(screen.getByRole('button', { name: 'Ask Copilot' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign in to use the Copilot.');
  expect(screen.queryByRole('region', { name: 'Copilot answer' })).not.toBeInTheDocument();
});

it('renders the bounded trace timeline, context cards, statuses, duration labels, summaries, and sources', async () => {
  const user = userEvent.setup();
  const context = copilotContextFixture();
  const run = copilotRunFixture({
    context,
    steps: [
      agentStepFixture({
        key: 'asset_context',
        title: 'Asset Context',
        status: 'completed',
        simulated_duration_ms: 35,
        duration_label: 'Simulated duration — 35 ms (demo)',
        summary:
          'Resolved selected asset NIS Pump (NIS-01) and component Impeller (impeller).',
        source_refs: ['asset:3', 'type_part:2'],
        sources: [],
      }),
      agentStepFixture(),
      agentStepFixture({
        key: 'diagnostic_assistant',
        title: 'Diagnostic Assistant',
        status: 'completed',
        simulated_duration_ms: 160,
        duration_label: 'Simulated duration — 160 ms (demo)',
        summary: 'Generated grounded answer with 1 citation(s).',
      }),
      agentStepFixture({
        key: 'parts_lookup',
        title: 'Parts Lookup',
        status: 'completed',
        simulated_duration_ms: 55,
        duration_label: 'Simulated duration — 55 ms (demo)',
        summary:
          'Found 2 component(s) for this asset type; selected component Impeller (impeller).',
        source_refs: ['type_part:2'],
        sources: [],
      }),
      agentStepFixture({
        key: 'maintenance_draft',
        title: 'Maintenance Draft',
        status: 'skipped',
        simulated_duration_ms: 0,
        duration_label: 'Simulated duration — 0 ms (demo)',
        summary: 'No maintenance intent detected; draft step skipped.',
        source_refs: [],
        sources: [],
      }),
    ],
  });
  setupFetch({
    chatResult: copilotResponse({ context }),
    traceResult: run,
  });
  renderPage();

  await screen.findByRole('heading', { level: 1, name: 'Manufacturing Copilot' });
  await user.type(
    screen.getByLabelText('Ask about maintenance evidence'),
    'How often should I inspect the bearing?',
  );
  await user.click(screen.getByRole('button', { name: 'Ask Copilot' }));

  const answer = await screen.findByRole('region', { name: 'Copilot answer' });
  expect(answer).toBeInTheDocument();
  const trace = await screen.findByRole('region', {
    name: 'Bounded agent trace',
  });

  expect(within(trace).getByText('Bounded')).toBeInTheDocument();
  expect(within(trace).getByText('Simulated')).toBeInTheDocument();
  expect(within(trace).getByText('Grounded')).toBeInTheDocument();
  expect(within(trace).getByText('1 citation')).toBeInTheDocument();
  expect(
    within(trace).getByRole('note', { name: 'Bounded trace honesty label' }),
  ).toHaveTextContent(/Bounded allowlisted workflow/);
  expect(
    within(trace).getByRole('note', { name: 'Bounded trace honesty label' }),
  ).toHaveTextContent(
    /Duration labels are simulated demo values, not measured wall-clock time/,
  );
  expect(
    within(trace).getByRole('note', { name: 'Bounded trace honesty label' }),
  ).toHaveTextContent(
    /No autonomous external actions, work-order writes, or machine control occur/,
  );

  expect(
    within(trace).getByText('How often should I inspect the bearing?'),
  ).toBeInTheDocument();
  expect(within(trace).getByText('NIS Pump (NIS-01)')).toBeInTheDocument();
  expect(within(trace).getByText('Impeller (impeller)')).toBeInTheDocument();
  expect(within(trace).getByText('Plant #1')).toBeInTheDocument();
  expect(within(trace).getByText('Allowlisted steps · 5')).toBeInTheDocument();

  const timeline = within(trace).getByRole('list', {
    name: 'Trace step timeline',
  });
  const stepArticles = within(timeline).getAllByRole('article');
  expect(stepArticles).toHaveLength(5);
  expect(
    stepArticles.map(
      (step) =>
        within(step).getByRole('heading', { level: 5 }).textContent,
    ),
  ).toEqual([
    'Asset Context',
    'Knowledge Retrieval',
    'Diagnostic Assistant',
    'Parts Lookup',
    'Maintenance Draft',
  ]);

  const assetStep = within(trace).getByRole('article', {
    name: 'Asset Context trace step',
  });
  expect(within(assetStep).getByText('Completed')).toBeInTheDocument();
  expect(
    within(assetStep).getByText('Simulated duration — 35 ms (demo)'),
  ).toBeInTheDocument();
  expect(
    within(assetStep).getByText(
      'Resolved selected asset NIS Pump (NIS-01) and component Impeller (impeller).',
    ),
  ).toBeInTheDocument();
  expect(within(assetStep).getByText('asset:3')).toBeInTheDocument();
  expect(within(assetStep).getByText('type_part:2')).toBeInTheDocument();
  expect(
    within(assetStep).queryByRole('list', { name: 'Asset Context sources' }),
  ).not.toBeInTheDocument();

  const knowledgeStep = within(trace).getByRole('article', {
    name: 'Knowledge Retrieval trace step',
  });
  expect(within(knowledgeStep).getByText('Completed')).toBeInTheDocument();
  expect(
    within(knowledgeStep).getByText('Simulated duration — 120 ms (demo)'),
  ).toBeInTheDocument();
  expect(
    within(knowledgeStep).getByText('Retrieved 1 approved excerpt(s) within scope.'),
  ).toBeInTheDocument();
  expect(within(knowledgeStep).getByText('chunk:55')).toBeInTheDocument();
  const knowledgeSources = within(knowledgeStep).getByRole('list', {
    name: 'Knowledge Retrieval sources',
  });
  expect(
    within(knowledgeSources).getByText('Pump bearing maintenance SOP'),
  ).toBeInTheDocument();
  expect(
    within(knowledgeSources).getByText('Synthetic demo document'),
  ).toBeInTheDocument();
  expect(
    within(knowledgeSources).getByText(
      'Inspect the drive-end bearing every 4000 operating hours.',
    ),
  ).toBeInTheDocument();
  expect(
    within(knowledgeSources).getByText(/Chunk #55 · Rev 1.0/),
  ).toBeInTheDocument();

  const partsStep = within(trace).getByRole('article', {
    name: 'Parts Lookup trace step',
  });
  expect(within(partsStep).getByText('Completed')).toBeInTheDocument();
  expect(
    within(partsStep).getByText('Simulated duration — 55 ms (demo)'),
  ).toBeInTheDocument();
  expect(within(partsStep).getByText('type_part:2')).toBeInTheDocument();

  const draftStep = within(trace).getByRole('article', {
    name: 'Maintenance Draft trace step',
  });
  expect(within(draftStep).getByText('Skipped')).toBeInTheDocument();
  expect(
    within(draftStep).getByText('Simulated duration — 0 ms (demo)'),
  ).toBeInTheDocument();
  expect(
    within(draftStep).getByText('No maintenance intent detected; draft step skipped.'),
  ).toBeInTheDocument();
  expect(
    within(draftStep).queryByRole('list', { name: 'Maintenance Draft sources' }),
  ).not.toBeInTheDocument();

  expect(
    within(answer).queryByRole('region', { name: 'Bounded agent trace' }),
  ).not.toBeInTheDocument();
});

it('shows a trace loading state while the run trace is pending', async () => {
  const user = userEvent.setup();
  let releaseTrace!: () => void;
  const traceGate = new Promise<void>((resolve) => {
    releaseTrace = resolve;
  });
  const { traceCalls } = setupFetch({
    traceHandler: async () => {
      await traceGate;
      return response(copilotRunFixture());
    },
  });
  renderPage();

  await screen.findByRole('heading', { level: 1, name: 'Manufacturing Copilot' });
  await user.type(
    screen.getByLabelText('Ask about maintenance evidence'),
    'How often should I inspect the bearing?',
  );
  await user.click(screen.getByRole('button', { name: 'Ask Copilot' }));

  expect(
    await screen.findByRole('status', { name: 'Agent trace loading' }),
  ).toHaveTextContent('Loading bounded agent trace…');
  await waitFor(() => expect(traceCalls).toEqual(['a'.repeat(32)]));
  expect(
    screen.queryByRole('region', { name: 'Bounded agent trace' }),
  ).not.toBeInTheDocument();

  await act(async () => {
    releaseTrace();
  });
  const trace = await screen.findByRole('region', {
    name: 'Bounded agent trace',
  });
  expect(within(trace).getByText('Knowledge Retrieval')).toBeInTheDocument();
  expect(
    screen.queryByRole('status', { name: 'Agent trace loading' }),
  ).not.toBeInTheDocument();
});

it('surfaces trace errors with retry and renders the trace after retry succeeds', async () => {
  const user = userEvent.setup();
  const { traceCalls } = setupFetch({
    traceHandler: (_runId, callIndex) =>
      callIndex === 1
        ? response({ code: 'not_found' }, 404)
        : response(copilotRunFixture()),
  });
  renderPage();

  await screen.findByRole('heading', { level: 1, name: 'Manufacturing Copilot' });
  await user.type(
    screen.getByLabelText('Ask about maintenance evidence'),
    'How often should I inspect the bearing?',
  );
  await user.click(screen.getByRole('button', { name: 'Ask Copilot' }));

  const errorRegion = await screen.findByRole('region', {
    name: 'Agent trace unavailable',
  });
  expect(within(errorRegion).getByRole('alert')).toHaveTextContent(
    'The agent trace for this run could not be found.',
  );
  expect(
    screen.queryByRole('region', { name: 'Bounded agent trace' }),
  ).not.toBeInTheDocument();
  await waitFor(() => expect(traceCalls).toHaveLength(1));

  await user.click(
    within(errorRegion).getByRole('button', { name: 'Retry trace' }),
  );
  const trace = await screen.findByRole('region', {
    name: 'Bounded agent trace',
  });
  expect(within(trace).getByText('Knowledge Retrieval')).toBeInTheDocument();
  await waitFor(() => expect(traceCalls).toHaveLength(2));
});

it('shows an explicit empty step state when a trace has no steps', () => {
  render(
    <MemoryRouter>
      <TracePanel run={copilotRunFixture({ steps: [] })} />
    </MemoryRouter>,
  );

  expect(
    screen.getByText('No trace steps were returned for this run.'),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('note', { name: 'Bounded trace honesty label' }),
  ).toBeInTheDocument();
});
