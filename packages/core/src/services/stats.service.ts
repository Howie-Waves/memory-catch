import type { EmbedderStatus, Health, Stats } from '@memory-catch/contract';
import type { CoreContext } from '../context';

export interface LlmInfo {
  configured: boolean;
  model: string | null;
  fake: boolean;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export class StatsService {
  constructor(
    private readonly ctx: CoreContext,
    private readonly llmInfo: () => LlmInfo,
    private readonly embedderStatus: () => EmbedderStatus,
  ) {}

  health(): Health {
    return {
      ok: true,
      name: 'memory-catch',
      version: this.ctx.config.version,
      apiVersion: 'v1',
      llm: this.llmInfo(),
      embedder: this.embedderStatus(),
      items: this.ctx.repos.items.countByStatus().total,
    };
  }

  stats(): Stats {
    const { repos, clock } = this.ctx;
    return {
      items: repos.items.countByStatus(),
      sessions: repos.sessions.count(),
      capturedThisWeek: repos.captures.countItemsSince(clock.now() - WEEK_MS),
      tabsClosed: repos.captures.countClosed(),
      opens: repos.items.sumOpens(),
      jobs: repos.jobs.status(),
      llmConfigured: this.llmInfo().configured,
      embedder: this.embedderStatus(),
    };
  }
}
