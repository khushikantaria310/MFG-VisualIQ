import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import { AppRoutes } from '@/App';
import type { AssetJob, CurrentUser } from '@/api/studio';
import {
  assetJobFixture,
  managerUser,
  technicianUser,
} from '@/test/studioFixture';
import StudioPage from './StudioPage';

const CREATED_JOB_ID = 'fedcba9876543210fedcba9876543210';

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface FetchOptions {
  me?: CurrentUser;
  jobs?: AssetJob[];
  createdJob?: AssetJob;
  meStatus?: number;
  jobsStatus?: number;
  jobsCode?: string;
  onCreate?: () => Response;
}

function setupFetch({
  me = managerUser,
  jobs = [assetJobFixture()],
  createdJob = assetJobFixture({
    id: CREATED_JOB_ID,
    name: 'Boiler feed pump',
    original_filename: 'boiler.png',
  }),
  meStatus = 200,
  jobsStatus = 200,
  jobsCode,
  onCreate,
}: FetchOptions = {}) {
  let storedJobs = [...jobs];
  let postBody: FormData | null = null;

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.endsWith('/auth/me')) {
      if (meStatus !== 200) return response({ code: 'unauthorized' }, meStatus);
      return response(me);
    }
    if (url.endsWith('/asset-jobs') && method === 'GET') {
      if (jobsStatus !== 200) {
        return response({ code: jobsCode ?? 'error' }, jobsStatus);
      }
      return response({ items: storedJobs });
    }
    if (url.endsWith('/asset-jobs') && method === 'POST') {
      postBody = init?.body as FormData;
      if (onCreate) return onCreate();
      storedJobs = [createdJob, ...storedJobs];
      return response(createdJob, 201);
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, getPostBody: () => postBody };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('renders persisted intake jobs, lifecycle, task package and safety boundaries', async () => {
  const { fetchMock } = setupFetch();
  render(
    <MemoryRouter>
      <StudioPage />
    </MemoryRouter>,
  );

  expect(screen.getByRole('heading', { level: 1, name: 'Asset Studio' })).toBeInTheDocument();
  expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
  expect(screen.getByRole('note', { name: 'Asset Studio safety boundary' })).toHaveTextContent(
    'No scripts are executed',
  );
  expect(screen.getByRole('note', { name: 'Asset Studio safety boundary' })).toHaveTextContent(
    'no engineering CAD is generated',
  );

  const jobButton = await screen.findByRole('button', {
    name: /Cooling water pump — front view/,
  });
  expect(jobButton).toHaveAttribute('aria-pressed', 'true');
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/auth/me',
    expect.objectContaining({ credentials: 'include' }),
  );
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/asset-jobs',
    expect.objectContaining({ credentials: 'include' }),
  );

  const detail = screen.getByRole('region', { name: 'Selected intake job' });
  expect(within(detail).getByText('Ready — task package available')).toBeInTheDocument();
  expect(within(detail).getByText('No script execution')).toBeInTheDocument();
  expect(within(detail).getByText(/Simulated workflow — no CAD generation/)).toBeInTheDocument();
  expect(within(detail).getByText('pump-reference.png')).toBeInTheDocument();
  expect(within(detail).getByText(/image\/png · 1\.3 KB/)).toBeInTheDocument();

  const lifecycle = within(detail).getByRole('region', { name: 'Intake lifecycle' });
  expect(within(lifecycle).getAllByRole('listitem')).toHaveLength(4);
  expect(within(lifecycle).getAllByText('Complete')).toHaveLength(3);
  expect(within(lifecycle).getByText('Skipped')).toBeInTheDocument();
  expect(within(lifecycle).getByText('3D geometry generation')).toBeInTheDocument();
  expect(within(lifecycle).getByText(/no scripts were executed/i)).toBeInTheDocument();

  const taskPackage = within(detail).getByRole('region', { name: 'Task package' });
  expect(within(taskPackage).getByText('asset-intake-task-01234567.md')).toBeInTheDocument();
  const packageText = within(taskPackage).getByLabelText(
    /Task package for Cooling water pump — front view/,
  );
  expect(packageText).toHaveTextContent('Not engineering CAD');
  expect(packageText).toHaveTextContent('No script execution');
});

it('submits a valid image and shows the created job with its task package', async () => {
  const created = assetJobFixture({
    id: CREATED_JOB_ID,
    name: 'Boiler feed pump',
    original_filename: 'boiler.png',
  });
  const { fetchMock, getPostBody } = setupFetch({ jobs: [], createdJob: created });
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <StudioPage />
    </MemoryRouter>,
  );

  expect(await screen.findByText('No image intake jobs yet.')).toBeInTheDocument();
  expect(screen.getByText('No selected intake job')).toBeInTheDocument();

  await user.type(screen.getByLabelText('Asset or reference name'), 'Boiler feed pump');
  await user.type(screen.getByLabelText(/Notes/), 'Side view');
  const file = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'boiler.png', {
    type: 'image/png',
  });
  await user.upload(screen.getByLabelText('Reference image'), file);
  await user.click(screen.getByRole('button', { name: 'Create intake job' }));

  expect(await screen.findByText(/Created simulated intake job fedcba98/)).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /Boiler feed pump/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    ),
  );
  const body = getPostBody();
  expect(body).toBeInstanceOf(FormData);
  expect(body?.get('name')).toBe('Boiler feed pump');
  expect(body?.get('notes')).toBe('Side view');
  const uploaded = body?.get('file');
  expect(uploaded).toBeInstanceOf(File);
  expect((uploaded as File).name).toBe('boiler.png');
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/asset-jobs',
    expect.objectContaining({ method: 'POST', body: expect.any(FormData) }),
  );

  const detail = screen.getByRole('region', { name: 'Selected intake job' });
  expect(within(detail).getByRole('heading', { name: 'Boiler feed pump' })).toBeInTheDocument();
  expect(
    within(detail).getByLabelText(/Task package for Boiler feed pump/),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Asset or reference name')).toHaveValue('');
  expect(screen.getByLabelText(/Notes/)).toHaveValue('');
});

it('validates empty, short, unsupported and oversized inputs before uploading', async () => {
  const { fetchMock } = setupFetch({ jobs: [] });
  const user = userEvent.setup({ applyAccept: false });
  render(
    <MemoryRouter>
      <StudioPage />
    </MemoryRouter>,
  );
  await screen.findByText('No image intake jobs yet.');

  await user.click(screen.getByRole('button', { name: 'Create intake job' }));
  expect(screen.getByText('Enter an asset or reference name between 2 and 120 characters.')).toBeInTheDocument();
  expect(screen.getByText('Choose a reference image to upload.')).toBeInTheDocument();

  await user.type(screen.getByLabelText('Asset or reference name'), 'P');
  const gif = new File(['GIF89a'], 'animation.gif', { type: 'image/gif' });
  await user.upload(screen.getByLabelText('Reference image'), gif);
  await user.click(screen.getByRole('button', { name: 'Create intake job' }));
  expect(screen.getByText('Only PNG, JPEG, and WebP images are accepted.')).toBeInTheDocument();
  expect(screen.queryByText('Choose a reference image to upload.')).toBeNull();

  const large = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'large.png', {
    type: 'image/png',
  });
  Object.defineProperty(large, 'size', { value: 10 * 1024 * 1024 + 1 });
  await user.clear(screen.getByLabelText('Asset or reference name'));
  await user.type(screen.getByLabelText('Asset or reference name'), 'Large pump image');
  await user.upload(screen.getByLabelText('Reference image'), large);
  await user.click(screen.getByRole('button', { name: 'Create intake job' }));
  expect(screen.getByText('The image is larger than the 10 MB limit.')).toBeInTheDocument();

  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
});

it.each([
  [403, 'Image intake requires an Admin or Plant Admin role.'],
  [422, 'Check the image file and asset details, then try again.'],
] as const)('shows a safe submit error for HTTP %i and keeps form values', async (status, message) => {
  const { fetchMock } = setupFetch({
    jobs: [],
    onCreate: () => response({ code: status === 403 ? 'forbidden' : 'validation_error' }, status),
  });
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <StudioPage />
    </MemoryRouter>,
  );
  await screen.findByText('No image intake jobs yet.');
  await user.type(screen.getByLabelText('Asset or reference name'), 'Rejected pump');
  await user.upload(
    screen.getByLabelText('Reference image'),
    new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'pump.png', { type: 'image/png' }),
  );
  await user.click(screen.getByRole('button', { name: 'Create intake job' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.getByLabelText('Asset or reference name')).toHaveValue('Rejected pump');
  expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
});

it('shows a view-only state for non-manager roles', async () => {
  setupFetch({ me: technicianUser, jobs: [assetJobFixture()] });
  render(
    <MemoryRouter>
      <StudioPage />
    </MemoryRouter>,
  );

  expect(await screen.findByText('View only')).toBeInTheDocument();
  expect(screen.getByText(/requires the Admin or Plant Admin role/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Create intake job' })).toBeNull();
  expect(screen.queryByLabelText('Reference image')).toBeNull();
  expect(
    screen.getByRole('button', { name: /Cooling water pump — front view/ }),
  ).toBeInTheDocument();
});

it.each([
  [401, 'Sign in to access assets.'],
  [403, 'Check the supplied values and try again.'],
  [422, 'Check the supplied values and try again.'],
] as const)('handles HTTP %i job-list errors without leaking server detail', async (status, message) => {
  setupFetch({
    jobsStatus: status,
    jobsCode: status === 403 ? 'forbidden_plant' : 'validation_error',
  });
  render(
    <MemoryRouter>
      <StudioPage />
    </MemoryRouter>,
  );

  expect(await screen.findByRole('alert')).toHaveTextContent(
    status === 403 ? 'outside your assigned scope' : message,
  );
  expect(screen.queryByText('private trace')).toBeNull();
  expect(screen.getByRole('heading', { level: 1, name: 'Asset Studio' })).toBeInTheDocument();
});

it('handles unauthenticated loading with a single sign-in prompt', async () => {
  setupFetch({ meStatus: 401, jobsStatus: 401 });
  render(
    <MemoryRouter>
      <StudioPage />
    </MemoryRouter>,
  );

  expect(await screen.findByRole('alert')).toHaveTextContent('Sign in');
  expect(screen.getAllByRole('alert')).toHaveLength(1);
});

it('copies and downloads the task package and reports clipboard failure safely', async () => {
  const writeText = vi.fn(async () => undefined);
  const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  const createObjectURL = vi.fn(() => 'blob:asset-studio-test');
  const revokeObjectURL = vi.fn();
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
  const anchorClick = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => undefined);

  try {
    setupFetch();
    render(
      <MemoryRouter>
        <StudioPage />
      </MemoryRouter>,
    );
    await screen.findByRole('button', { name: /Cooling water pump — front view/ });

    fireEvent.click(screen.getByRole('button', { name: 'Copy task package' }));
    expect(await screen.findByText('Task package copied to clipboard.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('No script execution: this job did not execute uploaded content.'),
    );

    writeText.mockRejectedValueOnce(new Error('denied'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy task package' }));
    expect(
      await screen.findByText('Copy failed. Select the package text and copy it manually.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Download task package' }));
    expect(
      await screen.findByText('Download started for asset-intake-task-01234567.md.'),
    ).toBeInTheDocument();
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:asset-studio-test');
  } finally {
    if (clipboardDescriptor) {
      Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
    } else {
      delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    }
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  }
});

it('renders the Asset Studio module at /studio inside the app shell', async () => {
  setupFetch({ jobs: [assetJobFixture()] });
  render(
    <MemoryRouter initialEntries={['/studio']}>
      <AppRoutes />
    </MemoryRouter>,
  );

  expect(await screen.findByRole('heading', { level: 1, name: 'Asset Studio' })).toBeInTheDocument();
  expect(screen.queryByText('Shell only')).toBeNull();
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
  const active = within(nav)
    .getAllByRole('link')
    .filter((link) => link.getAttribute('aria-current') === 'page');
  expect(active).toHaveLength(1);
  expect(active[0]).toHaveTextContent('Asset Studio');
});
