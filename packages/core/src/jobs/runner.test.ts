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

  it('looks at the queue once, however many jobs are added at the same moment', async () => {
    let finish = () => {};
    const busy = new Promise<void>((resolve) => (finish = resolve));
    const r = runner([{ type: 'enrich', lane: 'llm', run: () => busy }]);
    const looks = vi.spyOn(repos.jobs, 'nextRunAfter');
    r.start();
    for (let i = 0; i < 50; i++) r.schedule('enrich', { itemId: item() });
    await new Promise((resolve) => setImmediate(resolve));
    expect(looks).toHaveBeenCalledTimes(1); // once per job would keep a big library from answering for half a minute
    finish();
    await r.stop();
  });

  it('deduplicates active jobs of the same type and item', () => {
    const r = runner([{ type: 'enrich', lane: 'llm', run: async () => {} }]);
    const id = item();
    expect(r.schedule('enrich', { itemId: id })).not.toBeNull();
    expect(r.schedule('enrich', { itemId: id })).toBeNull();
  });

  it('runs once more when the same work was asked for while it ran', async () => {
    const seen: unknown[] = [];
    const id = item();
    const r: JobRunner = runner([
      {
        type: 'embed',
        lane: 'embed',
        run: async ({ payload }) => {
          seen.push(payload);
          // the text of the page changes while the old one is being read
          if (seen.length === 1) r.schedule('embed', { itemId: id, payload: { again: true } });
        },
      },
    ]);
    r.schedule('embed', { itemId: id });
    await r.drain();
    expect(seen).toEqual([{}, { again: true }]);
    expect(repos.jobs.status()).toEqual({ queued: 0, running: 0, failed: 0 });
  });

  it('starts over instead of failing when it was asked for again meanwhile', async () => {
    let calls = 0;
    const id = item();
    const r: JobRunner = runner([
      {
        type: 'enrich',
        lane: 'llm',
        run: async () => {
          calls++;
          if (calls > 1) return;
          r.schedule('enrich', { itemId: id });
          throw new PermanentJobError('the old text was broken');
        },
      },
    ]);
    r.schedule('enrich', { itemId: id });
    await r.drain();
    expect(calls).toBe(2);
    expect(repos.jobs.status().failed).toBe(0);
  });

  it('merges what is asked for twice while it waits: earliest time, highest priority, both wishes', async () => {
    const payloads: unknown[] = [];
    const r = runner([{ type: 'enrich', lane: 'llm', run: async ({ payload }) => void payloads.push(payload) }]);
    const id = item();
    r.schedule('enrich', { itemId: id, payload: { force: true }, delayMs: 60_000, priority: 80 });
    r.schedule('enrich', { itemId: id });
    await r.drain();
    expect(payloads).toEqual([{ force: true }]);
  });

  it('does what matters now before what can wait', async () => {
    const order: number[] = [];
    const r = runner([{ type: 'embed', lane: 'embed', run: async ({ job }) => void order.push(job.item_id!) }], { embed: 1 });
    const [bulk, now] = [item(), item()];
    r.schedule('embed', { itemId: bulk, priority: 80 });
    r.schedule('embed', { itemId: now });
    await r.drain();
    expect(order).toEqual([now, bulk]);
  });

  it('clears away old finished jobs and keeps recent and failed ones a while', async () => {
    const r = runner([
      { type: 'embed', lane: 'embed', run: async () => {} },
      { type: 'enrich', lane: 'llm', run: async () => Promise.reject(new PermanentJobError('no')) },
    ]);
    const id = item();
    r.schedule('embed', { itemId: id });
    r.schedule('enrich', { itemId: id });
    await r.drain();
    const count = () => repos.db.prepare('SELECT COUNT(*) FROM jobs').pluck().get();
    r.prune();
    expect(count()).toBe(2);
    clock.advance(2 * 86_400_000);
    r.prune();
    expect(count()).toBe(1); // the failed one is still shown
    clock.advance(31 * 86_400_000);
    r.prune();
    expect(count()).toBe(0);
  });

  it('looks for work once, however many jobs are queued in one go', async () => {
    let left = 500;
    let finished!: () => void;
    const done = new Promise<void>((resolve) => (finished = resolve));
    const r = new JobRunner({
      jobs: repos.jobs,
      clock,
      logger: silentLogger,
      handlers: [{ type: 'embed', lane: 'embed', run: async () => void (--left === 0 && finished()) }],
    });
    const looks = vi.spyOn(repos.jobs, 'nextRunAfter');
    r.start();
    for (let i = 0; i < 500; i++) r.schedule('embed', { itemId: item() });
    await done;
    await r.stop();
    expect(looks.mock.calls.length).toBeLessThan(510); // once per finished job, not once more per queued one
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
