import type { ReactNode } from 'react';
import { render } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { ApiClient, BrowserBridge, Locale } from '@memory-catch/client';
import type { ChatSurface } from '@memory-catch/contract';
import { AppProviders } from '../app/AppProviders';
import { fakeApi } from './fixtures';

interface PageOptions {
  /** Answers of the service; everything not mentioned is an empty library. */
  api?: Partial<ApiClient>;
  /** The address opened, and the pattern the page is shown for. Any other address shows its own path. */
  path?: string;
  route?: string;
  surface?: ChatSurface;
  bridge?: BrowserBridge | null;
  locale?: Locale;
}

/** Renders a page with every provider, a fake API and an in-memory router (returned to read or change the address). */
export function renderPage(element: ReactNode, opts: PageOptions = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: opts.route ?? '/', element }, { path: '*', element: <div>elsewhere</div> }], {
    initialEntries: [opts.path ?? '/'],
  });
  const api = fakeApi(opts.api);
  const view = render(
    <AppProviders client={client} api={api} surface={opts.surface ?? 'app'} locale={opts.locale ?? 'zh-CN'} bridge={opts.bridge ?? null}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  /** Where the user is now, e.g. "/search?q=rust". */
  const address = () => decodeURIComponent(`${router.state.location.pathname}${router.state.location.search}`);
  return { ...view, api, router, client, address };
}
