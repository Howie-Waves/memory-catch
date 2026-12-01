import type {
  ActionResultRequestInput,
  ActionResultResponse,
  BulkItemsRequest,
  BulkItemsResponse,
  CaptureRequestInput,
  CaptureResponse,
  ChatEvent,
  ChatRequestInput,
  ConversationDetail,
  ConversationList,
  Facets,
  Health,
  ItemDetail,
  ItemSummary,
  ListItemsQueryInput,
  ListItemsResponse,
  ListModelsRequestInput,
  ListModelsResponse,
  ListSessionsQueryInput,
  ListSessionsResponse,
  OkResponse,
  PatchItemRequest,
  ReindexResponse,
  SearchQueryInput,
  SearchResponse,
  SessionDetail,
  Settings,
  SettingsUpdateInput,
  Stats,
  UsageReport,
  HistorySyncRequestInput,
  HistorySyncResponse,
  TestLlmRequestInput,
  TestLlmResponse,
} from '@memory-catch/contract';
import { streamChat } from './chat';
import { createHttp, type Http, type HttpOptions } from './http';

/** Typed client for every Memory-Catch API v1 endpoint. The only way UIs talk to the server. */
export function createApiClient(opts: HttpOptions) {
  const http: Http = createHttp(opts);
  const get = <T>(path: string, query?: Record<string, unknown>) => http.request<T>('GET', path, { query });
  const send = <T>(method: string, path: string, json?: unknown) => http.request<T>(method, path, json === undefined ? {} : { json });

  return {
    http,
    // system
    health: () => get<Health>('/health'),
    stats: () => get<Stats>('/stats'),
    usage: () => get<UsageReport>('/usage'),
    syncHistory: (request: HistorySyncRequestInput) => send<HistorySyncResponse>('POST', '/history/sync', request),
    eventsUrl: () => http.url('/events'),
    openApiUrl: () => http.url('/openapi.json'),

    // captures
    capture: (request: CaptureRequestInput) => send<CaptureResponse>('POST', '/captures', request),
    uploadPdf: (itemId: number, bytes: ArrayBuffer | Blob | Uint8Array) =>
      http.request<ItemSummary>('PUT', `/items/${itemId}/pdf`, { body: bytes as BodyInit, contentType: 'application/pdf' }),

    // items
    listItems: (query: ListItemsQueryInput = {}) => get<ListItemsResponse>('/items', query as Record<string, unknown>),
    getItem: (id: number) => get<ItemDetail>(`/items/${id}`),
    patchItem: (id: number, patch: PatchItemRequest) => send<ItemDetail>('PATCH', `/items/${id}`, patch),
    deleteItem: (id: number) => send<OkResponse>('DELETE', `/items/${id}`),
    reprocessItem: (id: number) => send<ItemSummary>('POST', `/items/${id}/reprocess`),
    markOpened: (id: number) => send<ItemSummary>('POST', `/items/${id}/opened`),
    bulkItems: (request: BulkItemsRequest) => send<BulkItemsResponse>('POST', '/items/bulk', request),
    facets: () => get<Facets>('/facets'),
    search: (query: SearchQueryInput) => get<SearchResponse>('/search', query as Record<string, unknown>),

    // sessions
    listSessions: (query: ListSessionsQueryInput = {}) => get<ListSessionsResponse>('/sessions', query as Record<string, unknown>),
    getSession: (id: number) => get<SessionDetail>(`/sessions/${id}`),
    renameSession: (id: number, name: string) => send<SessionDetail>('PATCH', `/sessions/${id}`, { name }),

    // chat
    chat: (request: ChatRequestInput, opts: { signal?: AbortSignal } = {}): AsyncGenerator<ChatEvent> => streamChat(http, request, opts),
    listConversations: () => get<ConversationList>('/conversations'),
    getConversation: (id: string) => get<ConversationDetail>(`/conversations/${encodeURIComponent(id)}`),
    deleteConversation: (id: string) => send<OkResponse>('DELETE', `/conversations/${encodeURIComponent(id)}`),
    reportAction: (conversationId: string, actionId: string, result: ActionResultRequestInput) =>
      send<ActionResultResponse>('POST', `/conversations/${encodeURIComponent(conversationId)}/actions/${encodeURIComponent(actionId)}`, result),

    // settings
    getSettings: () => get<Settings>('/settings'),
    updateSettings: (update: SettingsUpdateInput) => send<Settings>('PUT', '/settings', update),
    testLlm: (request: TestLlmRequestInput) => send<TestLlmResponse>('POST', '/settings/test-llm', request),
    listModels: (request: ListModelsRequestInput) => send<ListModelsResponse>('POST', '/settings/list-models', request),
    reindex: () => send<ReindexResponse>('POST', '/settings/reindex'),
    reprocessAll: () => send<ReindexResponse>('POST', '/settings/reprocess-all'),

    // data
    exportUrl: () => http.url('/export'),
    wipe: () => send<OkResponse>('POST', '/danger/wipe', { confirm: 'WIPE' }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
