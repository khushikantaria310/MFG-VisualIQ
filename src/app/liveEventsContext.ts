import { createContext, useContext } from 'react';

import type { LiveConnectionStatus, LiveEvent } from '@/api/liveEvents';

export interface LiveEventsState {
  status: LiveConnectionStatus | 'idle';
  events: LiveEvent[];
  latest: LiveEvent | null;
  revision: number;
  retry: () => void;
}

export const IDLE_LIVE_EVENTS: LiveEventsState = {
  status: 'idle',
  events: [],
  latest: null,
  revision: 0,
  retry: () => undefined,
};

export const LiveEventsContext = createContext<LiveEventsState | null>(null);

export function useLiveEvents() {
  return useContext(LiveEventsContext) ?? IDLE_LIVE_EVENTS;
}

export function useLiveEventsOptional() {
  return useContext(LiveEventsContext);
}
