import { Factory, Menu, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';

import { getNavigationItem, NAVIGATION_ITEMS } from '@/app/navigation';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/cn';

function Brand() {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div
        className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-accent/30 bg-accent/10 text-accent"
        aria-hidden="true"
      >
        <Factory className="size-5" />
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold tracking-wide text-ink">
          MFG VisualIQ
        </p>
        <p className="truncate text-[11px] tracking-[0.16em] text-ink-subtle uppercase">
          Operations workspace
        </p>
      </div>
    </div>
  );
}

function SidebarNavigation({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav
        aria-label="Primary navigation"
        className="flex-1 overflow-y-auto px-3 py-5"
      >
        <p className="px-3 pb-2 text-[11px] font-semibold tracking-[0.18em] text-ink-subtle uppercase">
          Modules
        </p>
        <ul className="space-y-1">
          {NAVIGATION_ITEMS.map((item) => {
            const Icon = item.icon;

            return (
              <li key={item.id}>
                <NavLink
                  to={item.path}
                  end={item.path === '/'}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'group relative flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors',
                      isActive
                        ? 'border-accent/30 bg-accent/10 text-ink before:absolute before:top-1/2 before:left-0 before:h-5 before:w-0.5 before:-translate-y-1/2 before:rounded-full before:bg-accent'
                        : 'border-transparent text-ink-muted hover:bg-panel hover:text-ink',
                    )
                  }
                >
                  <Icon
                    className="size-4 shrink-0 opacity-80"
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="border-t border-line px-5 py-4">
        <p className="text-xs font-medium text-ink-muted">
          Local demo workspace
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-subtle">
          VisualIQ POC shell. No live plant connection.
        </p>
      </div>
    </div>
  );
}

export function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  const currentItem = getNavigationItem(location.pathname);

  const closeMenu = useCallback((restoreFocus: boolean) => {
    setMenuOpen(false);

    if (restoreFocus) {
      menuButtonRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!menuOpen) {
      return undefined;
    }

    closeButtonRef.current?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(true);
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeMenu, menuOpen]);

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <div className="flex min-h-dvh">
        <aside className="hidden w-72 shrink-0 border-r border-line bg-canvas-raised/90 lg:flex lg:flex-col">
          <div className="flex h-16 items-center border-b border-line px-5">
            <Brand />
          </div>
          <SidebarNavigation />
        </aside>

        {menuOpen ? (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div
              className="absolute inset-0 bg-canvas/85 backdrop-blur-sm"
              aria-hidden="true"
              data-testid="navigation-backdrop"
              onClick={() => closeMenu(true)}
            />
            <div
              id="mobile-navigation"
              role="dialog"
              aria-modal="true"
              aria-label="Navigation"
              className="relative flex h-full w-[min(20rem,85vw)] flex-col border-r border-line bg-canvas-raised shadow-2xl"
            >
              <div className="flex h-16 items-center justify-between gap-3 border-b border-line px-4">
                <Brand />
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => closeMenu(true)}
                  aria-label="Close navigation"
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-line bg-panel text-ink transition-colors hover:bg-panel-strong"
                >
                  <X className="size-5" aria-hidden="true" />
                </button>
              </div>
              <SidebarNavigation onNavigate={() => closeMenu(false)} />
            </div>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur">
            <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
              <button
                ref={menuButtonRef}
                type="button"
                aria-label="Open navigation"
                aria-expanded={menuOpen}
                aria-controls="mobile-navigation"
                onClick={() => setMenuOpen(true)}
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-line bg-panel text-ink transition-colors hover:bg-panel-strong lg:hidden"
              >
                <Menu className="size-5" aria-hidden="true" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink sm:text-base">
                  {currentItem?.label ?? 'Page not found'}
                </p>
                <p className="hidden truncate text-xs text-ink-subtle sm:block">
                  {currentItem?.summary ??
                    'The requested route is not part of the VisualIQ workspace.'}
                </p>
              </div>
              <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">
                POC mode
              </Badge>
            </div>
            <div
              role="note"
              aria-label="Demo data notice"
              className="flex items-center gap-2 border-t border-line/70 bg-warning/5 px-4 py-2 text-xs font-medium text-warning sm:px-6 lg:px-8"
            >
              <span
                className="inline-flex size-1.5 shrink-0 rounded-full bg-warning"
                aria-hidden="true"
              />
              <span>Demo data — not live plant telemetry</span>
            </div>
          </header>

          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8 lg:py-8"
          >
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
