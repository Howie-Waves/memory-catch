import { createContext, useContext, type ReactNode } from 'react';
import { createApiClient, type ApiClient } from '@memory-catch/client';

/** Same-origin by default: the UI is served by the local service (or proxied by Vite in dev). */
export const defaultApi: ApiClient = createApiClient({ baseUrl: '' });

const ApiContext = createContext<ApiClient>(defaultApi);

export function ApiProvider({ api, children }: { api: ApiClient; children: ReactNode }) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>;
}

export const useApi = (): ApiClient => useContext(ApiContext);
