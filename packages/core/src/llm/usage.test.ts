import { describe, expect, it } from 'vitest';
import { createTestContext } from '../test/harness';
import { StatsService } from '../services/stats.service';
import { localDay } from '../util/day';
import { collect, type LlmClient } from './types';
import { withUsage } from './usage';

const DAY = 24 * 60 * 60 * 1000;

function stubClient(usage = { inputTokens: 120, outputTokens: 30 }): LlmClient {
  return {
    format: 'fake',
    model: 'stub-model',
    providerKey: 'fake|stub',
    async *stream() {
      yield { type: 'text', delta: 'hi' };
      yield { type: 'done', message: { role: 'assistant', content: 'hi', toolCalls: [] }, stopReason: 'end', usage };
    },
    async complete() {
      return { text: 'hi', stopReason: 'end', usage };
    },
    async listModels() {
      return [];
    },
  } as LlmClient;
}

describe('model usage', () => {
  it('reports every finished call, streamed or not', async () => {
    const seen: unknown[] = [];
    const client = withUsage(stubClient(), (usage) => seen.push(usage));
    await collect(client.stream({ system: '', messages: [] }));
    await client.complete({ system: '', messages: [] });
    expect(seen).toEqual([
      { inputTokens: 120, outputTokens: 30 },
      { inputTokens: 120, outputTokens: 30 },
    ]);
  });

  it('never lets bookkeeping break a call', async () => {
    const client = withUsage(stubClient(), () => {
      throw new Error('disk full');
    });
    await expect(client.complete({ system: '', messages: [] })).resolves.toMatchObject({ text: 'hi' });
  });

  it('adds up per local day, slot and model', () => {
    const { ctx, repos, clock } = createTestContext();
    const stats = new StatsService(ctx, () => ({ configured: true, model: 'm', fake: false, reachable: true }), () => ({ mode: 'off', state: 'off', model: null, progress: null, message: null }));
    const today = localDay(clock.now());
    repos.usage.record(today, 'chat', 'glm', { inputTokens: 1000, outputTokens: 200 });
    repos.usage.record(today, 'chat', 'glm', { inputTokens: 500, outputTokens: 100 });
    repos.usage.record(today, 'background', 'glm', undefined); // provider sent no token counts
    repos.usage.record(localDay(clock.now() - 3 * DAY), 'background', 'glm', { inputTokens: 4000, outputTokens: 800 });
    repos.usage.record(localDay(clock.now() - 40 * DAY), 'chat', 'old-model', { inputTokens: 9, outputTokens: 9 });

    const report = stats.usage();
    expect(report.today.chat).toEqual({ calls: 2, inputTokens: 1500, outputTokens: 300 });
    expect(report.today.background).toEqual({ calls: 1, inputTokens: 0, outputTokens: 0 });
    expect(report.last7Days.background).toEqual({ calls: 2, inputTokens: 4000, outputTokens: 800 });
    expect(report.last30Days.chat.calls).toBe(2);
    expect(report.byModel).toEqual([{ model: 'glm', calls: 4, inputTokens: 5500, outputTokens: 1100 }]);
  });
});
