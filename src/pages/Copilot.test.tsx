import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import type { CopilotAsset, CopilotChatResult, CopilotPart } from '@/api/copilot';
import { copilotContextFixture, copilotResponse } from '@/test/copilotFixture';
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
}

function setupFetch({
  chatResult = copilotResponse(),
  chatStatus = 200,
  chatCode = 'error',
  assetsStatus = 200,
}: FetchOptions = {}) {
  const results = Array.isArray(chatResult) ? [...chatResult] : null;
  const postBodies: Record<string, unknown>[] = [];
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
    throw new Error(`Unexpected request: ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, postBodies };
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
  setupFetch({
    chatResult: copilotResponse({
      grounded: false,
      abstained: true,
      answer:
        'I do not have approved evidence for that question in this workspace, so I cannot answer or provide citations.',
      citations: [],
      sections: { sourced_facts: [], hypotheses: [], suggested_actions: [] },
      follow_ups: [],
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
