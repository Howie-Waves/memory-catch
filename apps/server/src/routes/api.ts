import {
  ActionParams,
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
  ExportDocument,
  Facets,
  Health,
  IdParams,
  ItemDetail,
  ItemSummary,
  ListItemsQuery,
  ListItemsResponse,
  ListModelsRequest,
  ListModelsResponse,
  ListSessionsQuery,
  ListSessionsResponse,
  MAX_PDF_BYTES,
  OkResponse,
  PatchItemRequest,
  PatchSessionRequest,
  ReindexResponse,
  SearchQuery,
  SearchResponse,
  SessionDetail,
  Settings,
  SettingsUpdate,
  Stats,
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
import { AppError, errorMessage, type Core } from '@memory-catch/core';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { streamSSE } from 'hono/streaming';
import { jsonBody, paramsOf, queryOf, respond } from '../http/validate';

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
  api.post('/captures', bodyLimit({ maxSize: 64 * 1024 * 1024 }), async (c) =>
    respond(c, CaptureResponse, core.capture.capture(await jsonBody(c, CaptureRequest))),
  );
  api.post('/history/sync', bodyLimit({ maxSize: 8 * 1024 * 1024 }), async (c) =>
    respond(c, HistorySyncResponse, core.history.sync(await jsonBody(c, HistorySyncRequest))),
  );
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

  // ---- data ---------------------------------------------------------------
  api.get('/export', (c) => {
    const doc = core.data.export();
    ExportDocument.parse(doc);
    c.header('Content-Disposition', `attachment; filename="memory-catch-export-${doc.exportedAt.slice(0, 10)}.json"`);
    return c.json(doc);
  });
  api.post('/danger/wipe', async (c) => {
    await jsonBody(c, WipeRequest);
    core.data.wipe();
    return respond(c, OkResponse, { ok: true });
  });

  return api;
}
