import { join } from 'node:path';
import type { TestLlmResponse } from '@memory-catch/contract';
import { ChatService } from './agent/chat.service';
import { DEFAULT_CORE_CONFIG, type CoreConfig, type CoreContext } from './context';
import { openDatabase } from './db/database';
import { createCardHandler, createEmbedHandler } from './embed/embed.job';
import { createEmbedder } from './embed/factory';
import { EmbeddingService } from './embed/service';
import type { Embedder } from './embed/types';
import { createEnrichHandler, createSessionNameHandler } from './enrich/enrich.job';
import { EventBus } from './events/bus';
import { createExtractHandler } from './extract/extract.job';
import type { FetchOptions } from './extract/fetcher';
import { JobRunner } from './jobs/runner';
import type { JobLane } from './jobs/types';
import { LlmError } from './llm/errors';
import { TASK_MARKERS } from './llm/markers';
import { LlmProvider } from './llm/provider';
import { ModelHealth } from './llm/health';
import { OUTAGE_MESSAGES } from './llm/errors';
import type { LlmClient, LlmEndpoint } from './llm/types';
import { createRepos, type Repos } from './repo';
import { SearchService } from './search/search.service';
import { CaptureService } from './services/capture.service';
import { DataService } from './services/data.service';
import { ItemsService } from './services/items.service';
import { SessionsService } from './services/sessions.service';
import { SettingsService, type SettingsEnv } from './services/settings.service';
import { StatsService } from './services/stats.service';
import { HistoryService } from './services/history.service';
import { systemClock, type Clock } from './util/clock';
import { localDay } from './util/day';
import { errorMessage } from './util/errors';
import { createLogger, type Logger } from './util/logger';

export interface CoreOptions {
  dataDir: string;
  /** Defaults to `<dataDir>/memory-catch.db`; use ':memory:' in tests. */
  dbPath?: string;
  version?: string;
  selfOrigins?: string[];
  /** Where the built browser extension lives (shown in the install guide). */
  extensionDir?: string | null;
  clock?: Clock;
  logger?: Logger;
  env?: SettingsEnv;
  /** Use the deterministic rule-based model instead of a real provider. */
  fakeLlm?: boolean;
  /** Force one model client for every slot (tests). */
  llm?: LlmClient;
  /** Force an embedder (tests). `null` disables embeddings; undefined = from settings. */
  embedder?: Embedder | null;
  /** Hugging Face mirror for the local embedding model. */
  hfEndpoint?: string;
  fetchOptions?: FetchOptions;
  runner?: { backoffMs?: number[]; pollMs?: number; concurrency?: Partial<Record<JobLane, number>> };
}

export interface Core {
  ctx: CoreContext;
  repos: Repos;
  bus: EventBus;
  runner: JobRunner;
  settings: SettingsService;
  llm: LlmProvider;
  embeddings: EmbeddingService;
  capture: CaptureService;
  items: ItemsService;
  sessions: SessionsService;
  search: SearchService;
  stats: StatsService;
  history: HistoryService;
  chat: ChatService;
  data: DataService;
  testLlm(endpoint: LlmEndpoint): Promise<TestLlmResponse>;
  listModels(endpoint: LlmEndpoint): Promise<string[]>;
  /** Re-queues understanding for every item (e.g. after switching models). */
  reprocessAll(): number;
  start(): void;
  close(): Promise<void>;
}

/** Composition root of the domain layer. HTTP and UI live elsewhere. */
export function createCore(opts: CoreOptions): Core {
  const clock = opts.clock ?? systemClock;
  const logger = opts.logger ?? createLogger('info');
  const config: CoreConfig = {
    ...DEFAULT_CORE_CONFIG,
    dataDir: opts.dataDir,
    version: opts.version ?? DEFAULT_CORE_CONFIG.version,
    selfOrigins: opts.selfOrigins ?? [],
  };
  const repos = createRepos(openDatabase(opts.dbPath ?? join(opts.dataDir, 'memory-catch.db')));
  const bus = new EventBus();
  const runner = new JobRunner({
    jobs: repos.jobs,
    clock,
    logger,
    onStatus: (jobs) => bus.emit({ type: 'jobs.status', jobs }),
    ...opts.runner,
  });
  const ctx: CoreContext = { repos, bus, clock, logger, scheduler: runner, config };

  const settings = new SettingsService(repos, opts.env ?? {}, {
    dataDir: opts.dataDir,
    version: config.version,
    fakeLlm: Boolean(opts.fakeLlm || opts.llm),
    extensionDir: opts.extensionDir ?? null,
  });
  const health = new ModelHealth(clock, logger);
  health.onRecovered(() => runner.wake(['enrich', 'name_session']));
  const llm = new LlmProvider(settings, {
    fake: Boolean(opts.fakeLlm),
    override: opts.llm,
    health,
    onUsage: (slot, model, usage) => repos.usage.record(localDay(clock.now()), slot, model, usage),
  });
  const embeddings = new EmbeddingService(ctx, () =>
    opts.embedder !== undefined
      ? opts.embedder
      : createEmbedder(settings.embeddingConfig(), { cacheDir: join(opts.dataDir, 'models'), remoteHost: opts.hfEndpoint }),
  );
  const capture = new CaptureService(ctx, () => settings.captureSettings());
  const history = new HistoryService(ctx, settings);
  const items = new ItemsService(ctx, embeddings);
  const sessions = new SessionsService(ctx);
  const search = new SearchService(ctx, embeddings);
  const stats = new StatsService(ctx, () => llm.info(), () => embeddings.status());
  const chat = new ChatService({ ctx, llm, search, items, sessions, history });
  const data = new DataService(ctx, items, chat, embeddings);

  runner.register(createExtractHandler(ctx, capture, opts.fetchOptions));
  runner.register(createEnrichHandler({ ctx, llm, settings, capture }));
  runner.register(createSessionNameHandler({ ctx, llm, settings, capture, sessions }));
  runner.register(createEmbedHandler(ctx, embeddings, capture));
  runner.register(createCardHandler(embeddings));

  const requeueEnrichment = (states: string[]) => {
    // pages remembered automatically only go to the model when the user allowed it
    const autoToo = settings.captureSettings().understandAuto ? 1 : 0;
    const ids = repos.items.idsWhere(`enrich_state IN (${states.map(() => '?').join(', ')}) AND (origin = 'manual' OR ? = 1)`, ...states, autoToo);
    for (const itemId of ids) {
      repos.items.update(itemId, { enrich_state: 'pending', last_error: null });
      runner.schedule('enrich', { itemId, payload: { force: true } });
    }
    return ids.length;
  };

  settings.onChange((change) => {
    if (change.embedding) embeddings.reload();
    if (change.llm) health.reset();
    if (change.llm && llm.background()) requeueEnrichment(['skipped', 'failed']);
    bus.emit({ type: 'settings.changed' });
  });

  return {
    ctx,
    repos,
    bus,
    runner,
    settings,
    llm,
    embeddings,
    capture,
    items,
    sessions,
    search,
    stats,
    history,
    chat,
    data,
    async testLlm(endpoint) {
      const started = performance.now();
      try {
        const client = llm.forEndpoint(endpoint);
        const result = await client.complete({
          system: `${TASK_MARKERS.connectionTest}\nReply with the single word OK.`,
          messages: [{ role: 'user', content: 'ping' }],
          maxTokens: 64,
        });
        return { ok: true, latencyMs: Math.round(performance.now() - started), sample: result.text.trim().slice(0, 200) || null, error: null };
      } catch (error) {
        const code = error instanceof LlmError ? error.code : 'unknown';
        return { ok: false, latencyMs: Math.round(performance.now() - started), sample: null, error: { code, message: errorMessage(error) } };
      }
    },
    listModels(endpoint) {
      return llm.forEndpoint(endpoint).listModels();
    },
    reprocessAll() {
      return requeueEnrichment(['pending', 'running', 'done', 'skipped', 'failed']);
    },
    start() {
      // pages whose understanding failed only because the model was unreachable get another go
      const outageFailures = repos.items.idsWhere(
        `enrich_state = 'failed' AND (${OUTAGE_MESSAGES.map(() => 'last_error LIKE ?').join(' OR ')})`,
        ...OUTAGE_MESSAGES.map((m) => `${m}%`),
      );
      for (const itemId of outageFailures) {
        repos.items.update(itemId, { enrich_state: 'pending', last_error: null });
        runner.schedule('enrich', { itemId });
      }
      if (outageFailures.length) logger.info(`重新安排了 ${outageFailures.length} 条之前因连不上模型而失败的后台理解`);
      runner.start();
      if (embeddings.current) {
        embeddings.reindexMissing();
        embeddings.backfillCards();
      }
    },
    async close() {
      await runner.stop();
      await embeddings.dispose();
      repos.db.close();
    },
  };
}
