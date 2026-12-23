import type { ComponentType } from 'react';
import { createBrowserRouter, isRouteErrorResponse, Link, Navigate, useRouteError, type RouteObject } from 'react-router';
import type { ChatSurface } from '@memory-catch/contract';
import { Button, EmptyState, Skeleton } from '../shared/ui';
import { useT } from '../shared/i18n';
import { AppLayout } from './layouts/AppLayout';
import { SidePanelLayout } from './layouts/SidePanelLayout';

function HomeLink() {
  const t = useT();
  return (
    <Link to="/" className="mc-link text-sm">
      {t('common.home')}
    </Link>
  );
}

function NotFound() {
  const t = useT();
  return <EmptyState title={t('common.notFound')} action={<HomeLink />} />;
}

function RouteError() {
  const t = useT();
  const error = useRouteError();
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : String(error);
  // after an update the page may ask for parts that are no longer there
  const outdated = /dynamically imported module|module script|Failed to fetch/i.test(message);
  return (
    <EmptyState
      title={t(outdated ? 'common.outdated' : 'chat.error')}
      body={outdated ? t('common.outdatedHint') : message}
      action={outdated ? <Button onClick={() => window.location.reload()}>{t('common.reload')}</Button> : <HomeLink />}
    />
  );
}

const Loading = () => <Skeleton className="mx-auto mt-10 h-64 max-w-4xl" />;

/** Each page is its own file for the browser, fetched when it is first needed. */
const page = (load: () => Promise<ComponentType>) => async () => ({ Component: await load() });

export function appRoutes(surface: ChatSurface): RouteObject[] {
  const panel = surface === 'sidepanel';
  return [
    {
      path: '/',
      Component: panel ? SidePanelLayout : AppLayout,
      ErrorBoundary: RouteError,
      HydrateFallback: Loading,
      children: [
        panel ? { index: true, element: <Navigate to="/page" replace /> } : { index: true, lazy: page(async () => (await import('../features/home/view/HomePage')).HomePage) },
        { path: 'library', lazy: page(async () => (await import('../features/library/view/LibraryPage')).LibraryPage) },
        { path: 'search', lazy: page(async () => (await import('../features/search/view/SearchPage')).SearchPage) },
        { path: 'topics', lazy: page(async () => (await import('../features/topics/view/TopicsPage')).TopicsPage) },
        { path: 'topics/:id', lazy: page(async () => (await import('../features/topics/view/TopicPage')).TopicPage) },
        { path: 'history', lazy: page(async () => (await import('../features/history/view/HistoryPage')).HistoryPage) },
        { path: 'items/:id', lazy: page(async () => (await import('../features/item/view/ItemPage')).ItemPage) },
        { path: 'sessions/:id', lazy: page(async () => (await import('../features/session/view/SessionPage')).SessionPage) },
        // one route with an optional id keeps the chat mounted when a new conversation gets its id
        { path: 'chat/:id?', lazy: page(async () => (await import('../features/chat/view/ChatPage')).ChatPage) },
        { path: 'capture', lazy: page(async () => (await import('../features/capture/view/CapturePage')).CapturePage) },
        { path: 'page', lazy: page(async () => (await import('../features/panel/view/ThisPage')).ThisPage) },
        { path: 'settings/:section?', lazy: page(async () => (await import('../features/settings/view/SettingsPage')).SettingsPage) },
        { path: '*', Component: NotFound },
      ],
    },
  ];
}

export function createAppRouter(surface: ChatSurface) {
  return createBrowserRouter(appRoutes(surface));
}
