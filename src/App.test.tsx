import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { AppRoutes } from '@/App';
import { NAVIGATION_ITEMS } from '@/app/navigation';

function renderAt(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('VisualIQ application shell routes', () => {
  it('renders all product modules in the primary navigation in the documented order', () => {
    renderAt();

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

  it.each(
    NAVIGATION_ITEMS.filter((item) => item.id !== 'assets').map((item) => [item.label, item.path] as const),
  )('renders the %s shell placeholder at %s', (label, path) => {
    renderAt(path);

    expect(
      screen.getByRole('heading', { level: 1, name: label }),
    ).toBeInTheDocument();
    expect(screen.getByText('Shell only')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Module shell ready' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/has no data or workflows wired yet/),
    ).toBeInTheDocument();

    const nav = screen.getByRole('navigation', {
      name: 'Primary navigation',
    });
    const activeLinks = within(nav)
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page');

    expect(activeLinks).toHaveLength(1);
    expect(activeLinks[0]).toHaveTextContent(label);
  });

  it('shows a not-found page for unknown routes and returns to Overview', async () => {
    const user = userEvent.setup();
    renderAt('/does-not-exist');

    expect(
      screen.getByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Back to Overview' }));

    expect(
      screen.getByRole('heading', { level: 1, name: 'Overview' }),
    ).toBeInTheDocument();
  });

  it('always displays the global demo data label', () => {
    renderAt();

    expect(
      screen.getByText('Demo data — not live plant telemetry'),
    ).toBeInTheDocument();
  });
});
