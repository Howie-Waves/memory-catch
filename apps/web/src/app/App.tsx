import { useMemo } from 'react';
import { QueryClient } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import type { ChatSurface } from '@memory-catch/contract';
import { ServerEventsProvider } from '../shared/api/ServerEventsProvider';
import { AppProviders } from './AppProviders';
import { createAppRouter } from './routes';

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
    },
  });
}

/** Composition root of the UI: providers + router. */
export function App({ surface }: { surface: ChatSurface }) {
  const client = useMemo(createQueryClient, []);
  const router = useMemo(() => createAppRouter(surface), [surface]);
  return (
    <AppProviders client={client} surface={surface}>
      <ServerEventsProvider>
        <RouterProvider router={router} />
      </ServerEventsProvider>
    </AppProviders>
  );
}
