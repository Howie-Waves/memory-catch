import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { subscribeServerEvents } from '@memory-catch/client';
import type { Health, ServerEvent, Stats } from '@memory-catch/contract';
import { useApi } from './client';
import { patchItemEverywhere, removeItemsEverywhere } from './cache';
import { qk } from './queryKeys';

const ConnectionContext = createContext<boolean>(true);

/** Keeps every cached query in sync with GET /events. Mount once near the root. */
export function ServerEventsProvider({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) {
  const api = useApi();
  const client = useQueryClient();
  const [connected, setConnected] = useState(true);
  const pending = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (!enabled) return;
    // invalidations are batched: a large capture emits hundreds of events
    const invalidateSoon = (...keys: string[]) => {
      for (const key of keys) pending.current.add(key);
      if (timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = undefined;
        const keys = [...pending.current];
        pending.current.clear();
        for (const key of keys) void client.invalidateQueries({ queryKey: [key] });
      }, 800);
    };

    const onEvent = (event: ServerEvent) => {
      switch (event.type) {
        case 'item.updated':
          patchItemEverywhere(client, event.item);
          invalidateSoon('stats', 'facets');
          break;
        case 'item.deleted':
          removeItemsEverywhere(client, [event.id]);
          invalidateSoon('stats', 'facets', 'topics', 'activity');
          break;
        case 'session.updated':
          invalidateSoon('sessions', 'items', 'session', 'stats', 'facets', 'activity', 'pageContext');
          break;
        case 'jobs.status':
          client.setQueryData<Stats>(qk.stats, (old) => (old ? { ...old, jobs: event.jobs } : old));
          break;
        case 'embedder.status':
          client.setQueryData<Health>(qk.health, (old) => (old ? { ...old, embedder: event.embedder } : old));
          client.setQueryData<Stats>(qk.stats, (old) => (old ? { ...old, embedder: event.embedder } : old));
          break;
        case 'settings.changed':
          invalidateSoon('settings', 'health', 'stats', 'items', 'sessions', 'facets', 'history');
          break;
        case 'topics.updated':
          invalidateSoon('topics', 'stats');
          break;
        case 'extensions.changed':
          invalidateSoon('extensions', 'stats');
          break;
      }
    };

    const unsubscribe = subscribeServerEvents(api.eventsUrl(), {
      onEvent,
      onConnectionChange: (ok) => {
        setConnected(ok);
        if (ok) void client.invalidateQueries();
      },
    });
    return () => {
      unsubscribe();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [api, client, enabled]);

  return <ConnectionContext.Provider value={connected}>{children}</ConnectionContext.Provider>;
}

export const useServerConnected = (): boolean => useContext(ConnectionContext);
