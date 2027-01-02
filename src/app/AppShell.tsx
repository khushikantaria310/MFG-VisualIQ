import { ArrowUpRight, Factory, Menu, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';

import { getNavigationItem, navigationFor } from '@/app/navigation';
import { useLiveEvents } from '@/app/liveEventsContext';
import {
  canManage,
  ROLE_LABELS,
  ROLE_WORKSPACES,
  useSession,
} from '@/api/auth';
import {
  liveEventRoute,
  liveEventSummary,
  type LiveConnectionStatus,
} from '@/api/liveEvents';
import { ApiError, request } from '@/api/assets';
import { RequestState } from '@/components/assets/RequestState';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/cn';

const LIVE_STATUS_LABELS: Record<LiveConnectionStatus | 'idle', string> = {
  idle: 'Waiting for session',
  connecting: 'Connecting',
  live: 'Connected — demo events only',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
  unavailable: 'Unavailable',
  unauthorized: 'Sign in required',
};

const LIVE_RETRY_STATUSES = new Set<LiveConnectionStatus | 'idle'>([
  'reconnecting',
  'offline',
  'unavailable',
  'unauthorized',
]);

const SESSION_BUTTON_CLASS =
  'mt-2 text-xs font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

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
  const session = useSession();
  const user = session?.data;
  const workspace = user ? ROLE_WORKSPACES[user.role] : null;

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
          {navigationFor(canManage(user)).map((item) => {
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
      <section
        aria-label="Role workspace summary"
        className="space-y-3 border-t border-line px-5 py-4"
      >
        {workspace && user ? (
          <div className="rounded-lg border border-accent/25 bg-accent/5 p-3">
            <p className="text-[10px] font-semibold tracking-[0.16em] text-ink-subtle uppercase">
              Role workspace
            </p>
            <p className="mt-1 text-sm font-medium text-ink">{workspace.title}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
              {workspace.description}
            </p>
            <Link
              to={workspace.path}
              onClick={onNavigate}
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {workspace.cta}
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        ) : session?.error ? (
          <div>
            <p className="text-xs font-medium text-warning">
              Demo session unavailable
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-subtle">
              Role and plant scope could not be loaded. Retry to restore the
              local demo session.
            </p>
            <button
              type="button"
              onClick={session.retry}
              className={SESSION_BUTTON_CLASS}
            >
              Retry session
            </button>
          </div>
        ) : (
          <p className="text-xs text-ink-muted">Loading demo session…</p>
        )}

        <div>
          {user ? (
            <>
              <p className="text-xs font-medium text-ink">{user.full_name}</p>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                {`${ROLE_LABELS[user.role]} · ${
                  user.plant_id === null
                    ? 'Organization-wide'
                    : `Plant #${user.plant_id}`
                }`}
              </p>
            </>
          ) : null}
          <p className="mt-2 text-[11px] leading-relaxed text-ink-subtle">
            Local demo workspace. No live plant connection.
          </p>
        </div>
      </section>
    </div>
  );
}

function LiveStreamBar() {
  const live = useLiveEvents();
  const session = useSession();
  const status = live.status;
  const label =
    status === 'idle' && session?.error
      ? 'Unavailable until session is restored'
      : LIVE_STATUS_LABELS[status];
  const canRetry = LIVE_RETRY_STATUSES.has(status);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/70 bg-panel/60 px-4 py-2 text-xs sm:px-6 lg:px-8">
      <div
        role="status"
        aria-label="Demo event stream status"
        className="flex items-center gap-2"
      >
        <span
          className={cn(
            'inline-flex size-1.5 shrink-0 rounded-full',
            status === 'live'
              ? 'bg-success'
              : status === 'reconnecting' || status === 'connecting'
                ? 'bg-warning'
                : 'bg-ink-subtle',
          )}
          aria-hidden="true"
        />
        <span className="font-medium text-ink-muted">
          Demo event stream: {label}
        </span>
      </div>
      <Badge variant="outline" className="hidden sm:inline-flex">
        Demo events only
      </Badge>
      {live.latest ? (
        <span className="min-w-0 flex-1 truncate text-ink-muted">
          Latest demo event:{' '}
          <Link
            to={liveEventRoute(live.latest)}
            className="font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {liveEventSummary(live.latest)}
          </Link>
        </span>
      ) : (
        <span className="flex-auto text-ink-subtle sm:flex-1">
          No demo events received yet.
        </span>
      )}
      {canRetry ? (
        <button
          type="button"
          onClick={live.retry}
          className="font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Retry demo stream
        </button>
      ) : null}
    </div>
  );
}

export function AppShell() {
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const currentItem = getNavigationItem(location.pathname);
  const session = useSession();
  const user = session?.data;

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
              <div className="flex shrink-0 items-center gap-2">
                {user ? (
                  <Badge variant="info" className="hidden md:inline-flex">
                    {ROLE_LABELS[user.role]}
                  </Badge>
                ) : null}
                {user && <Button size="sm" variant="secondary" disabled={loggingOut} onClick={async () => {
                  setLoggingOut(true);
                  setLogoutError(false);
                  try {
                    await request('auth/logout', { method: 'POST' });
                    session?.retry();
                    navigate('/', { replace: true });
                  } catch {
                    setLogoutError(true);
                  } finally {
                    setLoggingOut(false);
                  }
                }}>Sign out</Button>}
                <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">
                  POC mode
                </Badge>
              </div>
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
            <LiveStreamBar />
          </header>

          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8 lg:py-8"
          >
            {logoutError && <p role="alert">Sign out failed. Check the connection and try again.</p>}
            {session?.error instanceof ApiError && session.error.status === 401 ? (
              <section className="mx-auto max-w-sm rounded-xl border border-line bg-panel p-6">
                <h1 className="text-xl font-semibold">Sign in to VisualIQ</h1>
                <RequestState error={session.error} retry={session.retry} />
              </section>
            ) : <Outlet />}
          </main>
        </div>
      </div>
    </div>
  );
}
