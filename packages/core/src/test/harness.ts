import type { ServerEvent } from '@memory-catch/contract';
import { DEFAULT_CORE_CONFIG, type CoreContext } from '../context';
import { openDatabase } from '../db/database';
import { EventBus } from '../events/bus';
import { JobRunner } from '../jobs/runner';
import { createRepos } from '../repo';
import { ManualClock } from '../util/clock';
import { silentLogger } from '../util/logger';

/** Minimal context (in-memory DB, manual clock, recorded events) for service tests. */
export function createTestContext() {
  const repos = createRepos(openDatabase(':memory:'));
  const clock = new ManualClock();
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((event) => events.push(event));
  const runner = new JobRunner({ jobs: repos.jobs, clock, logger: silentLogger });
  const ctx: CoreContext = {
    repos,
    bus,
    clock,
    logger: silentLogger,
    scheduler: runner,
    config: { ...DEFAULT_CORE_CONFIG, dataDir: '/tmp/memory-catch-test', selfOrigins: ['http://localhost:7749'] },
  };
  return { ctx, repos, clock, bus, events, runner };
}

export function queuedJobs(repos: CoreContext['repos']): { type: string; item_id: number | null; session_id: number | null; run_after: number }[] {
  return repos.db
    .prepare("SELECT type, item_id, session_id, run_after FROM jobs WHERE state = 'queued' ORDER BY id")
    .all() as { type: string; item_id: number | null; session_id: number | null; run_after: number }[];
}
