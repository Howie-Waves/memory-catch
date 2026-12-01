import type { ReactNode } from 'react';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { ApiClient } from '@memory-catch/client';
import type { ChatSurface, ItemSummary } from '@memory-catch/contract';
import { ApiProvider } from '../shared/api/client';
import { BridgeProvider } from '../shared/bridge/BridgeProvider';
import { I18nProvider } from '../shared/i18n';
import { SurfaceProvider } from '../shared/lib/surface';
import { ToastProvider } from '../shared/ui';

/** Renders a page with every provider, a fake API and an in-memory router. */
export function renderPage(element: ReactNode, opts: { api: Partial<ApiClient>; path?: string; route?: string; surface?: ChatSurface }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: opts.route ?? '/', element }, { path: '*', element: <div>elsewhere</div> }], {
    initialEntries: [opts.path ?? '/'],
  });
  return render(
    <QueryClientProvider client={client}>
      <ApiProvider api={opts.api as ApiClient}>
        <I18nProvider locale="zh-CN">
          <ToastProvider>
            <BridgeProvider bridge={null}>
              <SurfaceProvider surface={opts.surface ?? 'app'}>
                <RouterProvider router={router} />
              </SurfaceProvider>
            </BridgeProvider>
          </ToastProvider>
        </I18nProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
}

export function makeItem(id: number, overrides: Partial<ItemSummary> = {}): ItemSummary {
  return {
    id,
    url: `https://example.com/${id}`,
    title: `收藏 ${id}`,
    domain: 'example.com',
    faviconUrl: null,
    kind: 'article',
    summary: `第 ${id} 条的摘要`,
    tags: ['rust'],
    note: null,
    status: 'active',
    origin: 'manual',
    lang: 'zh',
    wordCount: 100,
    contentSource: 'extension',
    processing: { extract: 'done', enrich: 'done', embed: 'done', error: null },
    firstCapturedAt: '2026-11-30T05:00:00.000Z',
    lastCapturedAt: '2026-11-30T05:00:00.000Z',
    captureCount: 1,
    lastSessionId: 1,
    openCount: 0,
    ...overrides,
  };
}
