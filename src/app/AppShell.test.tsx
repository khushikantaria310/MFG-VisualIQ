import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '@/App';
import { dashboardFixture } from '@/test/dashboardFixture';

function renderAt(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('AppShell interactions', () => {
  it('provides a skip link to the main content landmark', () => {
    renderAt();

    const skipLink = screen.getByRole('link', {
      name: 'Skip to main content',
    });
    const main = screen.getByRole('main');

    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');
  });

  it('opens the mobile navigation drawer and focuses the close control', async () => {
    const user = userEvent.setup();
    renderAt();

    const openButton = screen.getByRole('button', {
      name: 'Open navigation',
    });

    expect(openButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(openButton);

    expect(openButton).toHaveAttribute('aria-expanded', 'true');

    const dialog = screen.getByRole('dialog', { name: 'Navigation' });
    const closeButton = within(dialog).getByRole('button', {
      name: 'Close navigation',
    });
    const drawerNav = within(dialog).getByRole('navigation', {
      name: 'Primary navigation',
    });

    expect(closeButton).toHaveFocus();
    expect(within(drawerNav).getAllByRole('link')).toHaveLength(8);
  });

  it('closes the mobile drawer with Escape and restores focus', async () => {
    const user = userEvent.setup();
    renderAt();

    const openButton = screen.getByRole('button', {
      name: 'Open navigation',
    });

    await user.click(openButton);
    expect(
      screen.getByRole('dialog', { name: 'Navigation' }),
    ).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(
      screen.queryByRole('dialog', { name: 'Navigation' }),
    ).not.toBeInTheDocument();
    expect(openButton).toHaveFocus();
  });

  it('closes the mobile drawer when the backdrop is clicked', async () => {
    const user = userEvent.setup();
    renderAt();

    await user.click(
      screen.getByRole('button', { name: 'Open navigation' }),
    );
    await user.click(screen.getByTestId('navigation-backdrop'));

    expect(
      screen.queryByRole('dialog', { name: 'Navigation' }),
    ).not.toBeInTheDocument();
  });

  it('navigates from the mobile drawer and closes it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input.toString();
        const data = url.endsWith('/dashboard')
          ? dashboardFixture()
          : url.endsWith('/auth/me')
            ? {
                id: 3,
                org_id: 1,
                plant_id: 1,
                email: 'technician@example.com',
                full_name: 'Technician',
                role: 'technician',
              }
            : { items: [] };
        return new Response(JSON.stringify(data), { status: 200 });
      }),
    );
    const user = userEvent.setup();
    renderAt();

    await user.click(
      screen.getByRole('button', { name: 'Open navigation' }),
    );

    const dialog = screen.getByRole('dialog', { name: 'Navigation' });

    await user.click(
      within(dialog).getByRole('link', { name: 'Asset Studio' }),
    );

    expect(
      screen.queryByRole('dialog', { name: 'Navigation' }),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Asset Studio' }),
    ).toBeInTheDocument();
  });
});
