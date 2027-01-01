import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import type { CurrentUser, KnowledgeDocument } from '@/api/knowledge';
import { managerUser, technicianUser } from '@/test/studioFixture';
import {
  knowledgeDocument,
  knowledgeOptionsFixture,
  knowledgeSearchResponse,
} from '@/test/knowledgeFixture';
import KnowledgePage from './KnowledgePage';

function response(data: unknown, status = 200) {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface FetchOptions {
  me?: CurrentUser;
  documents?: KnowledgeDocument[];
  searchResults?: ReturnType<typeof knowledgeSearchResponse>;
  created?: KnowledgeDocument;
  meStatus?: number;
  documentsStatus?: number;
  uploadStatus?: number;
  onDelete?: () => void;
}

function setupFetch({
  me = managerUser,
  documents = [
    knowledgeDocument(),
    knowledgeDocument({
      id: 11,
      title: 'Legacy scan',
      file_name: 'legacy.png',
      status: 'failed',
      error_message: 'Extraction supports PDF, TXT, and Markdown files.',
      kind: 'other',
    }),
  ],
  searchResults = knowledgeSearchResponse(),
  created = knowledgeDocument({ id: 12, title: 'New safety SOP' }),
  meStatus = 200,
  documentsStatus = 200,
  uploadStatus = 201,
  onDelete,
}: FetchOptions = {}) {
  let storedDocuments = [...documents];
  let postBody: FormData | null = null;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.endsWith('/auth/me')) {
      if (meStatus !== 200) return response({ code: 'unauthorized' }, meStatus);
      return response(me);
    }
    if (url.includes('/knowledge/documents') && method === 'GET') {
      if (documentsStatus !== 200) return response({ code: 'error' }, documentsStatus);
      return response({
        items: storedDocuments,
        total: storedDocuments.length,
        page: 1,
        page_size: 100,
      });
    }
    if (url.endsWith('/knowledge/documents') && method === 'POST') {
      postBody = init?.body as FormData;
      if (uploadStatus !== 201) return response({ code: 'validation_error' }, uploadStatus);
      storedDocuments = [created, ...storedDocuments];
      return response(created, 201);
    }
    if (url.includes('/knowledge/documents/') && method === 'DELETE') {
      const id = Number(url.split('/').pop());
      storedDocuments = storedDocuments.filter((document) => document.id !== id);
      onDelete?.();
      return response(null, 204);
    }
    if (url.includes('/knowledge/search?')) {
      return response(searchResults);
    }
    if (url.includes('/plants?')) {
      return response({ items: knowledgeOptionsFixture.plants, total: 1, page_size: 100 });
    }
    if (url.includes('/asset-types?')) {
      return response({ items: knowledgeOptionsFixture.types, total: 1, page_size: 100 });
    }
    if (url.includes('/assets?')) {
      return response({ items: knowledgeOptionsFixture.assets, total: 1, page_size: 100 });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, getPostBody: () => postBody };
}

function renderPage() {
  return render(
    <MemoryRouter>
      <KnowledgePage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('lists scoped documents with ingestion, approval, and provenance status', async () => {
  setupFetch();
  renderPage();

  expect(
    await screen.findByRole('heading', { level: 1, name: 'Knowledge Hub' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('note', { name: 'Knowledge Hub honesty label' }),
  ).toHaveTextContent(/Only approved and ready documents are searchable/);
  const first = await screen.findByRole('listitem', { name: /Document Pump bearing maintenance SOP/ });
  expect(within(first).getByText('ready')).toBeInTheDocument();
  expect(within(first).getByText('Synthetic demo document')).toBeInTheDocument();
  expect(within(first).getByText('plant')).toBeInTheDocument();
  expect(within(first).getByRole('link', { name: /Download/ })).toHaveAttribute(
    'href',
    '/api/v1/documents/10/download',
  );

  const failed = screen.getByRole('listitem', { name: /Document Legacy scan/ });
  expect(within(failed).getByText('failed')).toBeInTheDocument();
  expect(
    within(failed).getByText(/Extraction supports PDF, TXT, and Markdown files/),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Delete Pump bearing maintenance SOP' }),
  ).toBeInTheDocument();
});

it('searches approved knowledge, renders citations, and shows empty states', async () => {
  const user = userEvent.setup();
  setupFetch();
  renderPage();

  await screen.findByRole('listitem', { name: /Document Pump bearing maintenance SOP/ });
  await user.type(screen.getByRole('textbox', { name: 'Search knowledge' }), 'bearing interval');
  await user.click(screen.getByRole('button', { name: 'Search' }));

  const result = await screen.findByRole('article', { name: 'Search result 1' });
  expect(within(result).getByText(/Pump bearing maintenance SOP/)).toBeInTheDocument();
  expect(within(result).getByText(/Bearing Maintenance/)).toBeInTheDocument();
  expect(within(result).getByText(/Page 1/)).toBeInTheDocument();
  expect(within(result).getByText(/Chunk #55/)).toBeInTheDocument();
  expect(
    within(result).getByText('Inspect the drive-end bearing every 4000 operating hours.'),
  ).toBeInTheDocument();
  expect(
    screen.getByText('1 cited excerpt found.'),
  ).toBeInTheDocument();

});

it('shows an honest empty state when no approved evidence matches', async () => {
  const user = userEvent.setup();
  setupFetch({ searchResults: knowledgeSearchResponse([]) });
  renderPage();

  await screen.findByRole('listitem', { name: /Document Pump bearing maintenance SOP/ });
  await user.type(screen.getByRole('textbox', { name: 'Search knowledge' }), 'unmatched token');
  await user.click(screen.getByRole('button', { name: 'Search' }));

  expect(
    await screen.findByText('No approved evidence matched that query.'),
  ).toBeInTheDocument();
});

it('validates upload fields, submits scope metadata, and refreshes the list', async () => {
  const user = userEvent.setup();
  const { getPostBody } = setupFetch();
  renderPage();

  await screen.findByRole('listitem', { name: /Document Pump bearing maintenance SOP/ });
  await user.click(await screen.findByRole('button', { name: 'Upload document' }));
  expect(await screen.findByText(/Enter a document title between 2 and 200 characters/)).toBeInTheDocument();
  expect(screen.getByText('Choose a plant.')).toBeInTheDocument();
  expect(screen.getByText('Choose a document file to upload.')).toBeInTheDocument();

  await user.type(screen.getByLabelText('Title'), 'Safety SOP');
  await user.selectOptions(screen.getByLabelText('Target plant'), '1');
  await user.selectOptions(screen.getByLabelText('Provenance'), 'synthetic');
  const file = new File(['# Safety\n\nLock out power.'], 'safety.md', {
    type: 'text/markdown',
  });
  await user.upload(screen.getByLabelText('File'), file);
  await user.click(screen.getByRole('button', { name: 'Upload document' }));

  expect(await screen.findByText(/Uploaded "New safety SOP". Ingestion status: ready./)).toBeInTheDocument();
  const body = getPostBody();
  expect(body?.get('scope')).toBe('plant');
  expect(body?.get('plant_id')).toBe('1');
  expect(body?.get('title')).toBe('Safety SOP');
  expect(body?.get('provenance')).toBe('synthetic');
  expect((body?.get('file') as File).name).toBe('safety.md');
  expect(
    await screen.findByRole('listitem', { name: /Document New safety SOP/ }),
  ).toBeInTheDocument();
});

it('shows view-only messaging for non-managers', async () => {
  setupFetch({ me: technicianUser });
  renderPage();

  await screen.findByRole('listitem', { name: /Document Pump bearing maintenance SOP/ });
  expect(screen.getByText('View and search only')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Upload document' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Delete Pump bearing maintenance SOP' }),
  ).not.toBeInTheDocument();
});

it('removes a document as manager and refreshes the list', async () => {
  const user = userEvent.setup();
  const onDelete = vi.fn();
  setupFetch({ onDelete });
  renderPage();

  await screen.findByRole('listitem', { name: /Document Pump bearing maintenance SOP/ });
  await user.click(
    screen.getByRole('button', { name: 'Delete Pump bearing maintenance SOP' }),
  );
  expect(onDelete).toHaveBeenCalledTimes(1);
  expect(
    await screen.findByRole('listitem', { name: /Document Legacy scan/ }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('listitem', { name: /Document Pump bearing maintenance SOP/ }),
  ).not.toBeInTheDocument();
});
