import type {
  ActionResultRequestInput,
  ActionResultResponse,
  ActivityResponse,
  Backup,
  BackupsResponse,
  BulkItemsRequest,
  BulkItemsResponse,
  CaptureRequestInput,
  CaptureResponse,
  ChatEvent,
  ChatRequestInput,
  ConversationDetail,
  ConversationList,
  ConversationSummary,
  Facets,
  ForgetHistoryRequest,
  ForgetHistoryResponse,
  Health,
  ImportLinksRequestInput,
  ImportResult,
  ItemDetail,
  ItemSummary,
  ListHistoryQueryInput,
  ListHistoryResponse,
  ListItemsQueryInput,
  ListItemsResponse,
  ListModelsRequestInput,
  ListModelsResponse,
  ListSessionsQueryInput,
  ListSessionsResponse,
  OkResponse,
  PageContextRequestInput,
  PageContextResponse,
  PairingStatus,
  PatchItemRequest,
  ReindexResponse,
  RelatedResponse,
  ResurfaceResponse,
  SearchQueryInput,
  SearchResponse,
  SessionDetail,
  Settings,
  SettingsUpdateInput,
  Stats,
  TopicDetail,
  TopicsResponse,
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
    eventsUrl: () => http.url('/events'),
    openApiUrl: () => http.url('/openapi.json'),

    // captures
    capture: (request: CaptureRequestInput) => send<CaptureResponse>('POST', '/captures', request),
    uploadPdf: (itemId: number, bytes: ArrayBuffer | Blob | Uint8Array) =>
      http.request<ItemSummary>('PUT', `/items/${itemId}/pdf`, { body: bytes as BodyInit, contentType: 'application/pdf' }),

    // browsing history
    syncHistory: (request: HistorySyncRequestInput) => send<HistorySyncResponse>('POST', '/history/sync', request),
    listHistory: (query: ListHistoryQueryInput = {}) => get<ListHistoryResponse>('/history', query as Record<string, unknown>),
    saveHistory: (ids: number[]) => send<CaptureResponse>('POST', '/history/save', { ids }),
    forgetHistory: (request: ForgetHistoryRequest) => send<ForgetHistoryResponse>('POST', '/history/forget', request),

    // insights
    activity: (days?: number) => get<ActivityResponse>('/activity', { days }),
    related: (id: number, limit?: number) => get<RelatedResponse>(`/items/${id}/related`, { limit }),
    pageContext: (request: PageContextRequestInput) => send<PageContextResponse>('POST', '/page-context', request),
    resurface: (limit?: number) => get<ResurfaceResponse>('/resurface', { limit }),
    snoozeItem: (id: number) => send<OkResponse>('POST', `/items/${id}/snooze`),
    listTopics: () => get<TopicsResponse>('/topics'),
    getTopic: (id: number) => get<TopicDetail>(`/topics/${id}`),
    renameTopic: (id: number, name: string) => send<TopicDetail>('PATCH', `/topics/${id}`, { name }),
    refreshTopics: () => send<TopicsResponse>('POST', '/topics/refresh'),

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
    renameConversation: (id: string, title: string) => send<ConversationSummary>('PATCH', `/conversations/${encodeURIComponent(id)}`, { title }),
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

    // browser extensions
    listExtensions: () => get<PairingStatus>('/extensions'),
    answerExtension: (id: string, allow: boolean) => send<PairingStatus>('POST', `/extensions/${encodeURIComponent(id)}`, { allow }),
    forgetExtension: (id: string) => send<PairingStatus>('DELETE', `/extensions/${encodeURIComponent(id)}`),

    // data
    exportUrl: () => http.url('/export'),
    /** The content of an export file, as it was read from disk. */
    importFile: (json: string | Blob) => http.request<ImportResult>('POST', '/import', { body: json, contentType: 'application/json' }),
    importLinks: (request: ImportLinksRequestInput) => send<ImportResult>('POST', '/import/links', request),
    listBackups: () => get<BackupsResponse>('/backups'),
    createBackup: () => send<Backup>('POST', '/backups'),
    restoreBackup: (name: string) => send<OkResponse>('POST', `/backups/${encodeURIComponent(name)}/restore`, { confirm: 'RESTORE' }),
    wipe: () => send<OkResponse>('POST', '/danger/wipe', { confirm: 'WIPE' }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
