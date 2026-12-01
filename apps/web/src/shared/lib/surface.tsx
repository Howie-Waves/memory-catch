import { createContext, useContext, type ReactNode } from 'react';
import type { ChatSurface } from '@memory-catch/contract';

const KEY = 'memory-catch.surface';

/** The UI is rendered either as a full app (normal tab) or compact inside the extension's side panel. */
export function detectSurface(): ChatSurface {
  if (typeof window === 'undefined') return 'app';
  const fromQuery = new URLSearchParams(window.location.search).get('surface');
  if (fromQuery === 'sidepanel') {
    sessionStorage.setItem(KEY, 'sidepanel');
    return 'sidepanel';
  }
  return sessionStorage.getItem(KEY) === 'sidepanel' ? 'sidepanel' : 'app';
}

const SurfaceContext = createContext<ChatSurface>('app');

export function SurfaceProvider({ surface, children }: { surface: ChatSurface; children: ReactNode }) {
  return <SurfaceContext.Provider value={surface}>{children}</SurfaceContext.Provider>;
}

export const useSurface = (): ChatSurface => useContext(SurfaceContext);
