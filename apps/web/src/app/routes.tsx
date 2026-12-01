import { createBrowserRouter, isRouteErrorResponse, Link, Navigate, useRouteError, type RouteObject } from 'react-router';
import type { ChatSurface } from '@memory-catch/contract';
import { LibraryPage } from '../features/library/view/LibraryPage';
import { SearchPage } from '../features/search/view/SearchPage';
import { ItemPage } from '../features/item/view/ItemPage';
import { SessionPage } from '../features/session/view/SessionPage';
import { ChatPage } from '../features/chat/view/ChatPage';
import { CapturePage } from '../features/capture/view/CapturePage';
import { SettingsPage } from '../features/settings/view/SettingsPage';
import { EmptyState } from '../shared/ui';
import { useT } from '../shared/i18n';
import { AppLayout } from './layouts/AppLayout';
import { SidePanelLayout } from './layouts/SidePanelLayout';

function NotFound() {
  return <EmptyState title="404" body={<Link to="/" className="text-accent-text hover:underline">Memory-Catch</Link>} />;
}

function RouteError() {
  const t = useT();
  const error = useRouteError();
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : String(error);
  return <EmptyState title={t('chat.error')} body={t('common.error', { message })} action={<Link to="/" className="text-accent-text hover:underline">{t('item.back')}</Link>} />;
}

export function appRoutes(surface: ChatSurface): RouteObject[] {
  return [
    {
      path: '/',
      Component: surface === 'sidepanel' ? SidePanelLayout : AppLayout,
      ErrorBoundary: RouteError,
      children: [
        surface === 'sidepanel' ? { index: true, element: <Navigate to="/chat" replace /> } : { index: true, Component: LibraryPage },
        { path: 'search', Component: SearchPage },
        { path: 'items/:id', Component: ItemPage },
        { path: 'sessions/:id', Component: SessionPage },
        // one route with an optional id keeps the chat mounted when a new conversation gets its id
        { path: 'chat/:id?', Component: ChatPage },
        { path: 'capture', Component: CapturePage },
        { path: 'settings', Component: SettingsPage },
        { path: '*', Component: NotFound },
      ],
    },
  ];
}

export function createAppRouter(surface: ChatSurface) {
  return createBrowserRouter(appRoutes(surface));
}
