import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useResource } from '@/api/assets';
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
  const session = useMemo<SessionState>(() => {
    if (user) {
      return { data: user, error: undefined, retry: resource.retry };
    }
    if (resource.data !== undefined) {
      return {
        data: undefined,
        error: new Error('The session response was not recognized.'),
        retry: resource.retry,
      };
    }
    return {
      data: undefined,
      error: resource.error,
      retry: resource.retry,
    };
  }, [resource.data, resource.error, resource.retry, user]);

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
      : `${userId}:${userRole ?? ''}:${userPlant === null || userPlant === undefined ? 'org' : userPlant}`;

  useEffect(() => {
    if (!scope) return undefined;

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
          setLiveState((current) =>
            current.scope === scope
              ? { ...current, status }
              : { scope, status, events: [], latest: null, revision: 0 },
          );
        },
      },
    );

    return () => {
      dispose();
    };
  }, [retryVersion, scope]);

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
      <LiveEventsContext.Provider value={live}>
        {children}
      </LiveEventsContext.Provider>
    </SessionContext.Provider>
  );
}
