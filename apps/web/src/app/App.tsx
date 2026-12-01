import { useMemo } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import type { ChatSurface } from '@memory-catch/contract';
import { ServerEventsProvider } from '../shared/api/ServerEventsProvider';
import { BridgeProvider } from '../shared/bridge/BridgeProvider';
import { I18nProvider } from '../shared/i18n';
import { SurfaceProvider } from '../shared/lib/surface';
import { ToastProvider } from '../shared/ui';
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
  const queryClient = useMemo(createQueryClient, []);
  const router = useMemo(() => createAppRouter(surface), [surface]);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <ToastProvider>
          <BridgeProvider>
            <SurfaceProvider surface={surface}>
              <ServerEventsProvider>
                <RouterProvider router={router} />
              </ServerEventsProvider>
            </SurfaceProvider>
          </BridgeProvider>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
