import type { JobsStatus } from '@memory-catch/contract';
import type { JobsRepo } from '../repo/jobs.repo';
import type { JobRow } from '../repo/rows';
import type { Clock } from '../util/clock';
import { errorMessage } from '../util/errors';
import type { Logger } from '../util/logger';
import {
  DeferJob,
  JOB_PRIORITY,
  PermanentJobError,
  type JobHandler,
  type JobLane,
  type JobScheduler,
  type JobType,
  type ScheduleOptions,
} from './types';

export interface JobRunnerOptions {
  jobs: JobsRepo;
  clock: Clock;
  logger: Logger;
  handlers?: JobHandler[];
  concurrency?: Partial<Record<JobLane, number>>;
  /** Delay before retry N (1-based attempts). */
  backoffMs?: number[];
  /** Safety poll interval while idle. */
  pollMs?: number;
  onStatus?: (status: JobsStatus) => void;
}

const DEFAULT_CONCURRENCY: Record<JobLane, number> = { extract: 3, llm: 2, embed: 1 };
const DEFAULT_BACKOFF = [5_000, 30_000, 120_000];
/** Finished jobs are only kept for looking at recent problems. */
const KEEP_DONE_MS = 24 * 60 * 60 * 1000;
const KEEP_FAILED_MS = 30 * KEEP_DONE_MS;

/**
 * Persistent background job runner. Jobs live in SQLite, so captures that are
 * still being processed survive restarts; anything "running" during a crash is
 * re-queued on start().
 */
export class JobRunner implements JobScheduler {
  private readonly handlers = new Map<string, JobHandler>();
  private readonly concurrency: Record<JobLane, number>;
  private readonly backoff: number[];
  private readonly pollMs: number;
  private readonly active: Record<JobLane, number> = { extract: 0, llm: 0, embed: 0 };
  private readonly inflight = new Set<Promise<void>>();
  private timer: NodeJS.Timeout | undefined;
  private started = false;
  private kicked = false;

  constructor(private readonly opts: JobRunnerOptions) {
    for (const handler of opts.handlers ?? []) this.register(handler);
    this.concurrency = { ...DEFAULT_CONCURRENCY, ...opts.concurrency };
    this.backoff = opts.backoffMs ?? DEFAULT_BACKOFF;
    this.pollMs = opts.pollMs ?? 2_000;
  }

  register(handler: JobHandler): void {
    this.handlers.set(handler.type, handler);
  }

  schedule(type: JobType, options: ScheduleOptions): number | null {
    const now = this.opts.clock.now();
    const id = this.opts.jobs.enqueue(
      {
        type,
        priority: options.priority ?? JOB_PRIORITY[type],
        itemId: options.itemId ?? null,
        sessionId: options.sessionId ?? null,
        payload: options.payload,
        runAfter: now + (options.delayMs ?? 0),
        maxAttempts: options.maxAttempts,
      },
      now,
    );
    this.kick();
    return id;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const recovered = this.opts.jobs.resetRunning(this.opts.clock.now());
    if (recovered) this.opts.logger.info(`恢复了 ${recovered} 个中断的后台任务`);
    this.kick();
  }

  async stop(): Promise<void> {
    this.started = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    await Promise.allSettled([...this.inflight]);
  }

  /** Forgets jobs that finished long ago. */
  prune(): number {
    const now = this.opts.clock.now();
    return this.opts.jobs.prune({ done: now - KEEP_DONE_MS, failed: now - KEEP_FAILED_MS });
  }

  /** Runs waiting jobs of these types now instead of at their scheduled time. */
  wake(types: JobType[]): void {
    if (this.opts.jobs.advance(types, this.opts.clock.now())) this.kick();
  }

  /** Wakes the runner (call after enqueueing outside of schedule()). Once is enough for any number of new jobs. */
  kick(): void {
    if (!this.started || this.kicked) return;
    this.kicked = true;
    setImmediate(() => {
      this.kicked = false;
      this.pump();
    });
  }

  /** Runs jobs until none are ready (respecting the clock). Test helper; works without start(). */
  async drain(maxRounds = 1000): Promise<void> {
    for (let round = 0; round < maxRounds; round++) {
      const started = this.fill();
      if (!started && this.inflight.size === 0) return;
      await Promise.race(this.inflight);
    }
    throw new Error('drain did not settle');
  }

  status(): JobsStatus {
    return this.opts.jobs.status();
  }

  private pump(): void {
    if (!this.started) return;
    this.fill();
    this.scheduleWake();
  }

  /** Claims as many ready jobs as lanes allow. Returns how many were started. */
  private fill(): number {
    let started = 0;
    for (const lane of Object.keys(this.active) as JobLane[]) {
      const types = this.typesFor(lane);
      while (this.active[lane] < this.concurrency[lane]) {
        const job = this.opts.jobs.claimNext(types, this.opts.clock.now());
        if (!job) break;
        this.active[lane]++;
        started++;
        const promise = this.execute(job, lane).finally(() => {
          this.inflight.delete(promise);
        });
        this.inflight.add(promise);
      }
    }
    return started;
  }

  private typesFor(lane: JobLane): string[] {
    return [...this.handlers.values()].filter((h) => h.lane === lane).map((h) => h.type);
  }

  private scheduleWake(): void {
    if (!this.started) return;
    if (this.timer) clearTimeout(this.timer);
    const next = this.opts.jobs.nextRunAfter([...this.handlers.keys()]);
    const now = this.opts.clock.now();
    const delay = next === undefined ? this.pollMs : Math.min(Math.max(next - now, 50), this.pollMs);
    this.timer = setTimeout(() => this.pump(), delay);
    this.timer.unref?.();
  }

  private async execute(job: JobRow, lane: JobLane): Promise<void> {
    const handler = this.handlers.get(job.type);
    const { jobs, clock, logger } = this.opts;
    try {
      if (!handler) throw new PermanentJobError(`no handler for job type ${job.type}`);
      const payload = JSON.parse(job.payload || '{}') as Record<string, unknown>;
      await handler.run({ job, payload });
      jobs.complete(job.id, clock.now());
    } catch (error) {
      const message = errorMessage(error);
      const now = clock.now();
      if (jobs.requeueIfAsked(job.id, now)) {
        logger.debug(`任务 ${job.type}#${job.id} 运行期间又有了新的请求，重新开始：${message}`);
      } else if (error instanceof DeferJob) {
        // not a failure: give back the attempt
        jobs.retry(job.id, message, now + error.delayMs, now);
        this.refundAttempt(job.id);
      } else if (!(error instanceof PermanentJobError) && job.attempts < job.max_attempts) {
        const delay = this.backoff[Math.min(job.attempts - 1, this.backoff.length - 1)] ?? 60_000;
        jobs.retry(job.id, message, now + delay, now);
        logger.warn(`任务 ${job.type}#${job.id} 失败，将在 ${Math.round(delay / 1000)}s 后重试：${message}`);
      } else {
        jobs.fail(job.id, message, now);
        logger.warn(`任务 ${job.type}#${job.id} 最终失败：${message}`);
        try {
          handler?.onFailed?.(job, error);
        } catch (hookError) {
          logger.error('onFailed hook threw', hookError);
        }
      }
    } finally {
      this.active[lane]--;
      this.opts.onStatus?.(this.opts.jobs.status());
      this.kick();
    }
  }

  private refundAttempt(id: number): void {
    // DeferJob is a scheduling decision, not an error: keep the attempt budget intact
    const row = this.opts.jobs.get(id);
    if (row && row.attempts > 0) {
      this.opts.jobs.setAttempts(id, row.attempts - 1);
    }
  }
}
