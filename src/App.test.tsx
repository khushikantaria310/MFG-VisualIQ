import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '@/App';
import { NAVIGATION_ITEMS } from '@/app/navigation';
import { dashboardFixture } from '@/test/dashboardFixture';

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status });
}

function renderAt(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => response(dashboardFixture())));
});

afterEach(() => vi.unstubAllGlobals());

describe('VisualIQ application shell routes', () => {
  it('renders all product modules in the primary navigation in the documented order', async () => {
    renderAt();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Overview' }),
    ).toBeInTheDocument();

    const nav = screen.getByRole('navigation', {
      name: 'Primary navigation',
    });
    const links = within(nav).getAllByRole('link');

    expect(links).toHaveLength(NAVIGATION_ITEMS.length);
    expect(
      links.map((link) => link.textContent?.replace(/\s+/g, ' ').trim()),
    ).toEqual(NAVIGATION_ITEMS.map((item) => item.label));
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      NAVIGATION_ITEMS.map((item) => item.path),
    );
  });

  it('shows a not-found page for unknown routes and returns to Overview', async () => {
    const user = userEvent.setup();
    renderAt('/does-not-exist');

    expect(
      screen.getByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Back to Overview' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Overview' }),
    ).toBeInTheDocument();
  });

  it('always displays the global demo data label', async () => {
    renderAt();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Overview' }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText('Demo data — not live plant telemetry').length,
    ).toBeGreaterThan(0);
  });
});
