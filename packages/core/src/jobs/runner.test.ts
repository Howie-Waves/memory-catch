import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../db/database';
import { createRepos, type Repos } from '../repo';
import { ManualClock } from '../util/clock';
import { silentLogger } from '../util/logger';
import { JobRunner } from './runner';
import { DeferJob, PermanentJobError, type JobHandler } from './types';
import { itemRow } from '../test/fixtures';

let repos: Repos;
let clock: ManualClock;

beforeEach(() => {
  repos = createRepos(openDatabase(':memory:'));
  clock = new ManualClock();
});

function runner(handlers: JobHandler[], concurrency = {}) {
  return new JobRunner({ jobs: repos.jobs, clock, logger: silentLogger, handlers, concurrency, backoffMs: [1000, 5000] });
}

const item = () => repos.items.insert(itemRow());

describe('JobRunner', () => {
  it('runs a job and marks it done', async () => {
    const payloads: unknown[] = [];
    const run = vi.fn(async (ctx: { payload: unknown }) => {
      payloads.push(ctx.payload);
    });
    const r = runner([{ type: 'enrich', lane: 'llm', run }]);
    const id = item();
    r.schedule('enrich', { itemId: id, payload: { force: true } });
    await r.drain();
    expect(run).toHaveBeenCalledOnce();
    expect(payloads).toEqual([{ force: true }]);
    expect(repos.jobs.status()).toEqual({ queued: 0, running: 0, failed: 0 });
  });

  it('retries with backoff, then fails and calls onFailed', async () => {
    const onFailed = vi.fn();
    const run = vi.fn(async () => {
      throw new Error('flaky');
    });
    const r = runner([{ type: 'embed', lane: 'embed', run, onFailed }]);
    r.schedule('embed', { itemId: item(), maxAttempts: 3 });

    await r.drain();
    expect(run).toHaveBeenCalledTimes(1);
    clock.advance(999);
    await r.drain();
    expect(run).toHaveBeenCalledTimes(1); // backoff not elapsed
    clock.advance(1);
    await r.drain();
    expect(run).toHaveBeenCalledTimes(2);
    clock.advance(5000);
    await r.drain();
    expect(run).toHaveBeenCalledTimes(3);
    expect(onFailed).toHaveBeenCalledOnce();
    expect(repos.jobs.status().failed).toBe(1);
  });

  it('does not retry permanent errors', async () => {
    const onFailed = vi.fn();
    const run = vi.fn(async () => {
      throw new PermanentJobError('bad key');
    });
    const r = runner([{ type: 'enrich', lane: 'llm', run, onFailed }]);
    r.schedule('enrich', { itemId: item() });
    await r.drain();
    clock.advance(1_000_000);
    await r.drain();
    expect(run).toHaveBeenCalledOnce();
    expect(onFailed).toHaveBeenCalledOnce();
  });

  it('defers without consuming attempts', async () => {
    let calls = 0;
    const r = runner([
      {
        type: 'name_session',
        lane: 'llm',
        run: async () => {
          calls++;
          if (calls < 3) throw new DeferJob(10_000);
        },
      },
    ]);
    const sessionId = repos.sessions.insert({ name: null, name_source: 'none', source: 'window', client_session_key: 'x', created_at: clock.now() });
    const jobId = r.schedule('name_session', { sessionId, maxAttempts: 1 })!;
    await r.drain();
    clock.advance(10_000);
    await r.drain();
    clock.advance(10_000);
    await r.drain();
    expect(calls).toBe(3);
    expect(repos.jobs.get(jobId)?.state).toBe('done');
  });

  it('respects lane concurrency', async () => {
    let concurrent = 0;
    let peak = 0;
    const run = async () => {
      concurrent++;
      peak = Math.max(peak, concurrent);
      await new Promise((resolve) => setTimeout(resolve, 5));
      concurrent--;
    };
    const r = runner([{ type: 'enrich', lane: 'llm', run }], { llm: 2 });
    for (let i = 0; i < 6; i++) r.schedule('enrich', { itemId: item() });
    await r.drain();
    expect(peak).toBe(2);
  });

  it('deduplicates active jobs of the same type and item', () => {
    const r = runner([{ type: 'enrich', lane: 'llm', run: async () => {} }]);
    const id = item();
    expect(r.schedule('enrich', { itemId: id })).not.toBeNull();
    expect(r.schedule('enrich', { itemId: id })).toBeNull();
  });

  it('wakes up on its own once started', async () => {
    const done = new Promise<void>((resolve) => {
      const r = new JobRunner({
        jobs: repos.jobs,
        clock: { now: () => Date.now() },
        logger: silentLogger,
        handlers: [{ type: 'enrich', lane: 'llm', run: async () => resolve() }],
      });
      r.start();
      r.schedule('enrich', { itemId: item() });
    });
    await expect(done).resolves.toBeUndefined();
  });
});
