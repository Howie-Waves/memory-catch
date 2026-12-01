import { z } from 'zod';
import { OkResponse } from './common';
import { CaptureRequest, CaptureResponse } from './captures';
import {
  BulkItemsRequest,
  BulkItemsResponse,
  Facets,
  ItemDetail,
  ItemSummary,
  ListItemsQuery,
  ListItemsResponse,
  PatchItemRequest,
  SearchQuery,
  SearchResponse,
} from './items';
import { ListSessionsQuery, ListSessionsResponse, PatchSessionRequest, SessionDetail } from './sessions';
import {
  ActionResultRequest,
  ActionResultResponse,
  ChatEvent,
  ChatRequest,
  ConversationDetail,
  ConversationList,
} from './chat';
import {
  ListModelsRequest,
  ListModelsResponse,
  ReindexResponse,
  Settings,
  SettingsUpdate,
  TestLlmRequest,
  TestLlmResponse,
} from './settings';
import { Health, Stats, UsageReport } from './stats';
import { ServerEvent } from './events';
import { ExportDocument, WipeRequest } from './data';
import { HistorySyncRequest, HistorySyncResponse } from './history';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type RouteTag = 'system' | 'captures' | 'items' | 'search' | 'sessions' | 'chat' | 'settings' | 'data';

export interface RouteDef {
  id: string;
  method: HttpMethod;
  /** Relative to API_BASE, Hono-style params (`/items/:id`). */
  path: string;
  summary: string;
  tag: RouteTag;
  params?: z.ZodObject;
  query?: z.ZodType;
  body?: z.ZodType;
  /** Defaults to application/json when `body` is set. */
  bodyContentType?: 'application/json' | 'application/pdf';
  response?: z.ZodType;
  /** Set for Server-Sent Events endpoints; the schema describes each event's data. */
  sse?: z.ZodType;
}

export const IdParams = z.object({ id: z.coerce.number().int().positive() });
export const ConversationParams = z.object({ id: z.string().min(1).max(100) });
export const ActionParams = z.object({ id: z.string().min(1).max(100), actionId: z.string().min(1).max(100) });

export const ROUTES = [
  // system
  { id: 'getHealth', method: 'GET', path: '/health', summary: '服务探活与能力', tag: 'system', response: Health },
  { id: 'getStats', method: 'GET', path: '/stats', summary: '本地统计与任务队列状态', tag: 'system', response: Stats },
  { id: 'getUsage', method: 'GET', path: '/usage', summary: '模型用量：调用次数与 tokens（今天、近 7 天、近 30 天）', tag: 'system', response: UsageReport },
  { id: 'streamEvents', method: 'GET', path: '/events', summary: '全局实时事件（SSE）', tag: 'system', sse: ServerEvent },
  { id: 'getOpenApi', method: 'GET', path: '/openapi.json', summary: 'OpenAPI 文档', tag: 'system' },

  // captures
  {
    id: 'capture',
    method: 'POST',
    path: '/captures',
    summary: '批量收纳标签页',
    tag: 'captures',
    body: CaptureRequest,
    response: CaptureResponse,
  },
  {
    id: 'uploadPdf',
    method: 'PUT',
    path: '/items/:id/pdf',
    summary: '上传条目对应的 PDF 原始字节',
    tag: 'captures',
    params: IdParams,
    bodyContentType: 'application/pdf',
    response: ItemSummary,
  },

  // browser history (mirrored by the extension so the assistant can find pages that were never saved)
  {
    id: 'syncHistory',
    method: 'POST',
    path: '/history/sync',
    summary: '同步浏览器历史记录（仅标题和链接）',
    tag: 'captures',
    body: HistorySyncRequest,
    response: HistorySyncResponse,
  },

  // items
  {
    id: 'listItems',
    method: 'GET',
    path: '/items',
    summary: '按最近收纳浏览条目',
    tag: 'items',
    query: ListItemsQuery,
    response: ListItemsResponse,
  },
  {
    id: 'bulkItems',
    method: 'POST',
    path: '/items/bulk',
    summary: '批量操作条目',
    tag: 'items',
    body: BulkItemsRequest,
    response: BulkItemsResponse,
  },
  { id: 'getItem', method: 'GET', path: '/items/:id', summary: '条目详情', tag: 'items', params: IdParams, response: ItemDetail },
  {
    id: 'patchItem',
    method: 'PATCH',
    path: '/items/:id',
    summary: '编辑条目',
    tag: 'items',
    params: IdParams,
    body: PatchItemRequest,
    response: ItemDetail,
  },
  { id: 'deleteItem', method: 'DELETE', path: '/items/:id', summary: '删除条目', tag: 'items', params: IdParams, response: OkResponse },
  {
    id: 'reprocessItem',
    method: 'POST',
    path: '/items/:id/reprocess',
    summary: '重新抽取、理解与向量化',
    tag: 'items',
    params: IdParams,
    response: ItemSummary,
  },
  {
    id: 'markItemOpened',
    method: 'POST',
    path: '/items/:id/opened',
    summary: '记录条目被重新打开（本地统计）',
    tag: 'items',
    params: IdParams,
    response: ItemSummary,
  },
  { id: 'getFacets', method: 'GET', path: '/facets', summary: '类型、标签、域名计数', tag: 'items', response: Facets },

  // search
  { id: 'search', method: 'GET', path: '/search', summary: '混合检索', tag: 'search', query: SearchQuery, response: SearchResponse },

  // sessions
  {
    id: 'listSessions',
    method: 'GET',
    path: '/sessions',
    summary: '收纳批次列表',
    tag: 'sessions',
    query: ListSessionsQuery,
    response: ListSessionsResponse,
  },
  { id: 'getSession', method: 'GET', path: '/sessions/:id', summary: '批次详情', tag: 'sessions', params: IdParams, response: SessionDetail },
  {
    id: 'patchSession',
    method: 'PATCH',
    path: '/sessions/:id',
    summary: '重命名批次',
    tag: 'sessions',
    params: IdParams,
    body: PatchSessionRequest,
    response: SessionDetail,
  },

  // chat
  { id: 'chat', method: 'POST', path: '/chat', summary: '与检索助手对话（SSE）', tag: 'chat', body: ChatRequest, sse: ChatEvent },
  { id: 'listConversations', method: 'GET', path: '/conversations', summary: '会话列表', tag: 'chat', response: ConversationList },
  {
    id: 'getConversation',
    method: 'GET',
    path: '/conversations/:id',
    summary: '会话详情',
    tag: 'chat',
    params: ConversationParams,
    response: ConversationDetail,
  },
  {
    id: 'deleteConversation',
    method: 'DELETE',
    path: '/conversations/:id',
    summary: '删除会话',
    tag: 'chat',
    params: ConversationParams,
    response: OkResponse,
  },
  {
    id: 'reportActionResult',
    method: 'POST',
    path: '/conversations/:id/actions/:actionId',
    summary: '回写助手提议动作的执行结果',
    tag: 'chat',
    params: ActionParams,
    body: ActionResultRequest,
    response: ActionResultResponse,
  },

  // settings
  { id: 'getSettings', method: 'GET', path: '/settings', summary: '读取设置（密钥打码）', tag: 'settings', response: Settings },
  {
    id: 'updateSettings',
    method: 'PUT',
    path: '/settings',
    summary: '更新设置',
    tag: 'settings',
    body: SettingsUpdate,
    response: Settings,
  },
  {
    id: 'testLlm',
    method: 'POST',
    path: '/settings/test-llm',
    summary: '测试模型连接',
    tag: 'settings',
    body: TestLlmRequest,
    response: TestLlmResponse,
  },
  {
    id: 'listModels',
    method: 'POST',
    path: '/settings/list-models',
    summary: '拉取服务商模型列表',
    tag: 'settings',
    body: ListModelsRequest,
    response: ListModelsResponse,
  },
  { id: 'reindex', method: 'POST', path: '/settings/reindex', summary: '重建语义向量', tag: 'settings', response: ReindexResponse },
  {
    id: 'reprocessAll',
    method: 'POST',
    path: '/settings/reprocess-all',
    summary: '重新理解全部条目',
    tag: 'settings',
    response: ReindexResponse,
  },

  // data
  { id: 'exportData', method: 'GET', path: '/export', summary: '导出全部数据', tag: 'data', response: ExportDocument },
  {
    id: 'wipeData',
    method: 'POST',
    path: '/danger/wipe',
    summary: '清空全部数据',
    tag: 'data',
    body: WipeRequest,
    response: OkResponse,
  },
] as const satisfies readonly RouteDef[];

export type RouteId = (typeof ROUTES)[number]['id'];

export function getRoute(id: RouteId): RouteDef {
  const route = ROUTES.find((r) => r.id === id);
  if (!route) throw new Error(`unknown route ${id}`);
  return route;
}
