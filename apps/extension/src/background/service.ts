import { ApiError, type ApiClient } from '@memory-catch/client';
import type { Health } from '@memory-catch/contract';

/** `waiting`: the service runs, but the user has not allowed this extension yet. */
export type ServerState = 'online' | 'offline' | 'waiting';

export interface ServerStatus {
  state: ServerState;
  llmConfigured: boolean | null;
}

/** Whether the service is there for this extension. */
export async function checkService(api: Pick<ApiClient, 'http'>): Promise<ServerStatus> {
  try {
    const health = await api.http.request<Health>('GET', '/health', { signal: AbortSignal.timeout(2_000) });
    return health.ok === true ? { state: 'online', llmConfigured: health.llm.configured } : { state: 'offline', llmConfigured: null };
  } catch (error) {
    const waiting = error instanceof ApiError && error.code === 'extension_not_paired';
    return { state: waiting ? 'waiting' : 'offline', llmConfigured: null };
  }
}
