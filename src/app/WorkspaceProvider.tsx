import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useLocation, useNavigate } from 'react-router-dom';
import { ApiError, request, useResource } from '@/api/assets';
import {
  isCurrentUser,
  SessionContext,
  type CurrentUser,
  type SessionState,
} from '@/api/auth';
import { subscribeLiveEvents } from '@/api/liveEvents';
import {
  IDLE_LIVE_EVENTS,
  LiveEventsContext,
  type LiveEventsState,
} from '@/app/liveEventsContext';

interface StoredLiveEvents {
  scope: string | null;
  status: LiveEventsState['status'];
  events: LiveEventsState['events'];
  latest: LiveEventsState['latest'];
  revision: number;
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const resource = useResource<CurrentUser>('auth/me');
  const user = isCurrentUser(resource.data) ? resource.data : undefined;
  const navigate = useNavigate();
  const location = useLocation();
  const retry = resource.retry;
  const signedIn = useCallback((account: CurrentUser) => {
    retry();
    if (account.role === 'technician' && location.pathname === '/' && !location.search && !location.hash) {
      navigate('/maintenance?queue=assigned', { replace: true });
    }
  }, [retry, location, navigate]);
  useEffect(() => {
    if (!user) return;
    window.addEventListener('visualiq:unauthorized', retry);
    return () => window.removeEventListener('visualiq:unauthorized', retry);
  }, [user, retry]);
  const session = useMemo<SessionState>(() => {
    if (user) {
      return { data: user, error: undefined, retry: resource.retry, signedIn };
    }
    if (resource.data !== undefined) {
      return {
        data: undefined,
        error: new Error('The session response was not recognized.'),
        retry: resource.retry, signedIn,
      };
    }
    return {
      data: undefined,
      error: resource.error,
      retry: resource.retry, signedIn,
    };
  }, [resource.data, resource.error, resource.retry, user, signedIn]);

  const [liveState, setLiveState] = useState<StoredLiveEvents>({
    scope: null,
    status: 'idle',
    events: [],
    latest: null,
    revision: 0,
  });
  const [retryVersion, setRetryVersion] = useState(0);
  const retryLive = useCallback(() => setRetryVersion((value) => value + 1), []);

  const userId = user?.id;
  const userRole = user?.role;
  const userPlant = user?.plant_id;
  const scope =
    userId === undefined
      ? null
      : `${resource.attempt}:${user?.org_id}:${userId}:${userRole ?? ''}:${userPlant === null || userPlant === undefined ? 'org' : userPlant}`;

  useEffect(() => {
    if (!scope) return undefined;

    const controller = new AbortController();
    const dispose = subscribeLiveEvents(
      (event) => {
        setLiveState((current) => {
          const base =
            current.scope === scope
              ? current
              : { scope, status: 'live' as const, events: [], latest: null, revision: 0 };
          return {
            scope,
            status: 'live',
            events: [event, ...base.events].slice(0, 20),
            latest: event,
            revision: base.revision + 1,
          };
        });
      },
      {
        onStatus: (status) => {
          // Recheck the cookie before treating a stream-only denial as a logout.
          if (status === 'unauthorized') {
            const signal = controller.signal;
            void request<CurrentUser>('auth/me', { signal }).then(account => {
              if (!signal.aborted && (account.id !== userId || account.org_id !== user?.org_id ||
                  account.role !== userRole || account.plant_id !== userPlant)) retry();
            }, error => {
              if (!signal.aborted && error instanceof ApiError && error.status === 401) retry();
            });
          }
          setLiveState((current) =>
            current.scope === scope
              ? { ...current, status }
              : { scope, status, events: [], latest: null, revision: 0 },
          );
        },
      },
    );

    return () => {
      controller.abort();
      dispose();
    };
  }, [retryVersion, scope, retry, userId, user?.org_id, userPlant, userRole]);

  const live = useMemo<LiveEventsState>(() => {
    if (!scope || liveState.scope !== scope) {
      if (!scope) return IDLE_LIVE_EVENTS;
      return {
        status: 'connecting',
        events: [],
        latest: null,
        revision: 0,
        retry: retryLive,
      };
    }
    return {
      status: liveState.status,
      events: liveState.events,
      latest: liveState.latest,
      revision: liveState.revision,
      retry: retryLive,
    };
  }, [liveState, retryLive, scope]);

  return (
    <SessionContext.Provider value={session}>
      <LiveEventsContext.Provider key={resource.attempt} value={live}>
        {children}
      </LiveEventsContext.Provider>
    </SessionContext.Provider>
  );
}
