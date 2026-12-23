import type { EmbedderStatus, Health, Stats, UsagePeriod, UsageReport, UsageTotals } from '@memory-catch/contract';
import { localDay } from '../util/day';
import type { CoreContext } from '../context';

export interface LlmInfo {
  configured: boolean;
  model: string | null;
  fake: boolean;
  reachable: boolean;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export class StatsService {
  constructor(
    private readonly ctx: CoreContext,
    private readonly llmInfo: () => LlmInfo,
    private readonly embedderStatus: () => EmbedderStatus,
    private readonly extensionSeenAt: () => string | null = () => null,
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

  /** Model calls and tokens; days are the user's local days. */
  usage(): UsageReport {
    const now = this.ctx.clock.now();
    const day = (offset: number) => localDay(now - offset * 24 * 60 * 60 * 1000);
    const rows = this.ctx.repos.usage.since(day(29));
    const empty = (): UsageTotals => ({ calls: 0, inputTokens: 0, outputTokens: 0 });
    const add = (into: UsageTotals, row: UsageTotals) => {
      into.calls += row.calls;
      into.inputTokens += row.inputTokens;
      into.outputTokens += row.outputTokens;
    };
    const period = (from: string): UsagePeriod => {
      const result = { chat: empty(), background: empty() };
      for (const row of rows) if (row.day >= from) add(row.slot === 'chat' ? result.chat : result.background, row);
      return result;
    };
    const byModel = new Map<string, UsageTotals>();
    for (const row of rows) {
      const totals = byModel.get(row.model) ?? empty();
      add(totals, row);
      byModel.set(row.model, totals);
    }
    return {
      today: period(day(0)),
      last7Days: period(day(6)),
      last30Days: period(day(29)),
      byModel: [...byModel].map(([model, totals]) => ({ model, ...totals })).sort((a, b) => b.calls - a.calls),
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
      history: repos.history.count(),
      topics: repos.topics.count(),
      extensionSeenAt: this.extensionSeenAt(),
    };
  }
}
