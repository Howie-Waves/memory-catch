import {
  ActionParams,
  ActivityQuery,
  ActivityResponse,
  AnswerPairingRequest,
  Backup,
  BackupParams,
  BackupsResponse,
  BulkItemsRequest,
  BulkItemsResponse,
  CaptureRequest,
  CaptureResponse,
  HistorySyncRequest,
  HistorySyncResponse,
  ChatRequest,
  ConversationDetail,
  ConversationList,
  ConversationParams,
  ConversationSummary,
  ExportDocument,
  ExtensionParams,
  Facets,
  ForgetHistoryRequest,
  ForgetHistoryResponse,
  Health,
  IdParams,
  ImportLinksRequest,
  ImportResult,
  ItemDetail,
  ItemSummary,
  ListHistoryQuery,
  ListHistoryResponse,
  ListItemsQuery,
  ListItemsResponse,
  ListModelsRequest,
  ListModelsResponse,
  ListSessionsQuery,
  ListSessionsResponse,
  MAX_PDF_BYTES,
  OkResponse,
  PageContextRequest,
  PageContextResponse,
  PairingStatus,
  PatchConversationRequest,
  PatchItemRequest,
  PatchSessionRequest,
  PatchTopicRequest,
  ReindexResponse,
  RelatedQuery,
  RelatedResponse,
  RestoreBackupRequest,
  ResurfaceQuery,
  ResurfaceResponse,
  SaveHistoryRequest,
  SearchQuery,
  SearchResponse,
  SessionDetail,
  Settings,
  SettingsUpdate,
  Stats,
  TopicDetail,
  TopicsResponse,
  UsageReport,
  TestLlmRequest,
  TestLlmResponse,
  WipeRequest,
  ActionResultRequest,
  ActionResultResponse,
  buildOpenApiDocument,
  type ChatEvent,
  type ServerEvent,
} from '@memory-catch/contract';
import { AppError, assertExportFile, errorMessage, type Core } from '@memory-catch/core';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { jsonBody, paramsOf, queryOf, rawJson, respond } from '../http/validate';

const MB = 1024 * 1024;

export interface ApiOptions {
  version: string;
  port: number;
}

/** All /api/v1 routes. Thin: validate with the contract, call the core, validate the response. */
export function createApiRoutes(core: Core, opts: ApiOptions): Hono {
  const api = new Hono();

  // ---- system -------------------------------------------------------------
  api.get('/health', (c) => respond(c, Health, core.stats.health()));
  api.get('/stats', (c) => respond(c, Stats, core.stats.stats()));
  api.get('/usage', (c) => respond(c, UsageReport, core.stats.usage()));
  api.get('/openapi.json', (c) => c.json(buildOpenApiDocument({ version: opts.version, serverUrl: `http://localhost:${opts.port}` })));

  api.get('/events', (c) =>
    streamSSE(c, async (stream) => {
      const queue: ServerEvent[] = [];
      let wake: (() => void) | null = null;
      let open = true;
      const unsubscribe = core.bus.subscribe((event) => {
        queue.push(event);
        wake?.();
      });
      stream.onAbort(() => {
        open = false;
        unsubscribe();
        wake?.();
      });
      while (open) {
        if (!queue.length) {
          await Promise.race([new Promise<void>((resolve) => (wake = resolve)), stream.sleep(15_000)]);
          wake = null;
        }
        if (!open) break;
        if (!queue.length) {
          await stream.write(': ping\n\n');
          continue;
        }
        // coalesce bursts: keep only the latest update per item
        const batch = queue.splice(0);
        const latest = new Map<string, ServerEvent>();
        batch.forEach((event, i) => latest.set(event.type === 'item.updated' ? `item:${event.item.id}` : `${event.type}:${i}`, event));
        for (const event of latest.values()) await stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
      }
    }),
  );

  // ---- captures -----------------------------------------------------------
  api.post('/captures', bodyLimit({ maxSize: 64 * MB }), async (c) =>
    respond(c, CaptureResponse, core.capture.capture(await jsonBody(c, CaptureRequest))),
  );
  api.post('/history/sync', bodyLimit({ maxSize: 8 * MB }), async (c) =>
    respond(c, HistorySyncResponse, core.history.sync(await jsonBody(c, HistorySyncRequest))),
  );
  api.get('/history', (c) => respond(c, ListHistoryResponse, core.history.list(queryOf(c, ListHistoryQuery))));
  api.post('/history/save', async (c) => respond(c, CaptureResponse, core.history.save(await jsonBody(c, SaveHistoryRequest))));
  api.post('/history/forget', async (c) => respond(c, ForgetHistoryResponse, core.history.forget(await jsonBody(c, ForgetHistoryRequest))));
  api.put(
    '/items/:id/pdf',
    bodyLimit({
      maxSize: MAX_PDF_BYTES,
      onError: (c) => c.json({ error: { code: 'payload_too_large', message: 'PDF 太大（上限 50MB）' } }, 413),
    }),
    async (c) => {
      const { id } = paramsOf(c, IdParams);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      return respond(c, ItemSummary, await core.capture.attachPdf(id, bytes));
    },
  );

  // ---- items --------------------------------------------------------------
  api.get('/items', (c) => respond(c, ListItemsResponse, core.items.list(queryOf(c, ListItemsQuery))));
  api.post('/items/bulk', async (c) => respond(c, BulkItemsResponse, core.items.bulk(await jsonBody(c, BulkItemsRequest))));
  api.get('/items/:id', (c) => respond(c, ItemDetail, core.items.get(paramsOf(c, IdParams).id)));
  api.patch('/items/:id', async (c) =>
    respond(c, ItemDetail, core.items.patch(paramsOf(c, IdParams).id, await jsonBody(c, PatchItemRequest))),
  );
  api.delete('/items/:id', (c) => {
    core.items.delete(paramsOf(c, IdParams).id);
    return respond(c, OkResponse, { ok: true });
  });
  api.post('/items/:id/reprocess', (c) => respond(c, ItemSummary, core.items.reprocess(paramsOf(c, IdParams).id)));
  api.post('/items/:id/opened', (c) => respond(c, ItemSummary, core.items.markOpened(paramsOf(c, IdParams).id)));
  api.get('/facets', (c) => respond(c, Facets, core.items.facets()));
  api.get('/search', async (c) => respond(c, SearchResponse, await core.search.search(queryOf(c, SearchQuery))));

  // ---- insights -----------------------------------------------------------
  api.get('/activity', (c) => respond(c, ActivityResponse, core.insights.activity(queryOf(c, ActivityQuery))));
  api.get('/items/:id/related', (c) => respond(c, RelatedResponse, core.insights.related(paramsOf(c, IdParams).id, queryOf(c, RelatedQuery))));
  api.post('/page-context', async (c) => respond(c, PageContextResponse, await core.insights.pageContext(await jsonBody(c, PageContextRequest))));
  api.get('/resurface', (c) => respond(c, ResurfaceResponse, core.insights.resurface(queryOf(c, ResurfaceQuery))));
  api.post('/items/:id/snooze', (c) => {
    core.insights.snooze(paramsOf(c, IdParams).id);
    return respond(c, OkResponse, { ok: true });
  });
  api.get('/topics', (c) => respond(c, TopicsResponse, core.topics.list()));
  api.post('/topics/refresh', async (c) => {
    await core.topics.regroup();
    return respond(c, TopicsResponse, core.topics.list());
  });
  api.get('/topics/:id', (c) => respond(c, TopicDetail, core.topics.get(paramsOf(c, IdParams).id)));
  api.patch('/topics/:id', async (c) => respond(c, TopicDetail, core.topics.rename(paramsOf(c, IdParams).id, await jsonBody(c, PatchTopicRequest))));

  // ---- sessions -----------------------------------------------------------
  api.get('/sessions', (c) => respond(c, ListSessionsResponse, core.sessions.list(queryOf(c, ListSessionsQuery))));
  api.get('/sessions/:id', (c) => respond(c, SessionDetail, core.sessions.get(paramsOf(c, IdParams).id)));
  api.patch('/sessions/:id', async (c) =>
    respond(c, SessionDetail, core.sessions.rename(paramsOf(c, IdParams).id, (await jsonBody(c, PatchSessionRequest)).name)),
  );

  // ---- chat ---------------------------------------------------------------
  api.post('/chat', async (c) => {
    const request = await jsonBody(c, ChatRequest);
    return streamSSE(c, async (stream) => {
      const controller = new AbortController();
      stream.onAbort(() => controller.abort());
      let chain = Promise.resolve();
      const emit = (event: ChatEvent) => {
        chain = chain.then(() => (stream.aborted ? undefined : stream.writeSSE({ event: event.type, data: JSON.stringify(event) })));
      };
      try {
        await core.chat.send(request, emit, controller.signal);
      } catch (error) {
        const code = error instanceof AppError ? error.code : 'internal';
        emit({ type: 'error', code, message: errorMessage(error) });
      }
      await chain;
    });
  });
  api.get('/conversations', (c) => respond(c, ConversationList, core.chat.list()));
  api.get('/conversations/:id', (c) => respond(c, ConversationDetail, core.chat.get(paramsOf(c, ConversationParams).id)));
  api.patch('/conversations/:id', async (c) =>
    respond(c, ConversationSummary, core.chat.rename(paramsOf(c, ConversationParams).id, await jsonBody(c, PatchConversationRequest))),
  );
  api.delete('/conversations/:id', (c) => {
    core.chat.delete(paramsOf(c, ConversationParams).id);
    return respond(c, OkResponse, { ok: true });
  });
  api.post('/conversations/:id/actions/:actionId', async (c) => {
    const { id, actionId } = paramsOf(c, ActionParams);
    return respond(c, ActionResultResponse, core.chat.applyActionResult(id, actionId, await jsonBody(c, ActionResultRequest)));
  });

  // ---- settings -----------------------------------------------------------
  api.get('/settings', (c) => respond(c, Settings, core.settings.getPublic()));
  api.put('/settings', async (c) => respond(c, Settings, core.settings.update(await jsonBody(c, SettingsUpdate))));
  api.post('/settings/test-llm', async (c) => {
    const { endpoint, slot } = await jsonBody(c, TestLlmRequest);
    return respond(
      c,
      TestLlmResponse,
      await core.testLlm({ ...endpoint, apiKey: core.settings.resolveKey(slot, endpoint.apiKey) }),
    );
  });
  api.post('/settings/list-models', async (c) => {
    const body = await jsonBody(c, ListModelsRequest);
    try {
      const models = await core.listModels({
        format: body.format,
        baseUrl: body.baseUrl,
        apiKey: core.settings.resolveKey(body.slot, body.apiKey),
        model: 'list-models',
      });
      return respond(c, ListModelsResponse, { models });
    } catch (error) {
      throw new AppError('llm_error', `无法获取模型列表：${errorMessage(error)}`);
    }
  });
  api.post('/settings/reindex', (c) => respond(c, ReindexResponse, { queued: core.embeddings.reindexMissing(true) }));
  api.post('/settings/reprocess-all', (c) => respond(c, ReindexResponse, { queued: core.reprocessAll() }));

  // ---- browser extensions ---------------------------------------------------
  api.get('/extensions', (c) => respond(c, PairingStatus, core.pairing.status()));
  api.post('/extensions/:id', async (c) =>
    respond(c, PairingStatus, core.pairing.answer(paramsOf(c, ExtensionParams).id, (await jsonBody(c, AnswerPairingRequest)).allow)),
  );
  api.delete('/extensions/:id', (c) => respond(c, PairingStatus, core.pairing.remove(paramsOf(c, ExtensionParams).id)));

  // ---- data ---------------------------------------------------------------
  api.get('/export', (c) => {
    const doc = core.data.export();
    ExportDocument.parse(doc);
    c.header('Content-Disposition', `attachment; filename="memory-catch-export-${doc.exportedAt.slice(0, 10)}.json"`);
    return c.json(doc);
  });
  api.post('/import', bodyLimit({ maxSize: 400 * MB, onError: (c) => c.json({ error: { code: 'payload_too_large', message: '文件太大（上限 400MB）' } }, 413) }), async (c) => {
    const file = await rawJson(c);
    assertExportFile(file);
    return respond(c, ImportResult, core.imports.importDocument(file));
  });
  api.post('/import/links', bodyLimit({ maxSize: 64 * MB }), async (c) => respond(c, ImportResult, core.imports.importLinks(await jsonBody(c, ImportLinksRequest))));
  api.get('/backups', (c) => respond(c, BackupsResponse, core.backups.list()));
  api.post('/backups', async (c) => respond(c, Backup, await core.backups.create()));
  api.post('/backups/:name/restore', async (c) => {
    const { name } = paramsOf(c, BackupParams);
    await jsonBody(c, RestoreBackupRequest);
    await core.backups.restore(name);
    return respond(c, OkResponse, { ok: true });
  });
  api.post('/danger/wipe', async (c) => {
    await jsonBody(c, WipeRequest);
    core.data.wipe();
    return respond(c, OkResponse, { ok: true });
  });

  return api;
}
