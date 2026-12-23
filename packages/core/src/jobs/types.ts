import type { JobRow } from '../repo/rows';

export type JobType = 'extract' | 'enrich' | 'embed' | 'card' | 'name_session';

/** Lanes have independent concurrency limits so slow model calls never block PDF parsing, etc. */
export type JobLane = 'extract' | 'llm' | 'embed';

export const JOB_PRIORITY: Record<JobType, number> = {
  extract: 10,
  enrich: 20,
  embed: 30,
  card: 35,
  name_session: 40,
};

export interface ScheduleOptions {
  itemId?: number;
  sessionId?: number;
  payload?: Record<string, unknown>;
  delayMs?: number;
  maxAttempts?: number;
  /** Lower runs first; defaults to the priority of the job type. */
  priority?: number;
}

/** For work nobody is waiting for, such as reading a few thousand imported bookmarks. */
export const LOW_PRIORITY = 80;

export interface JobScheduler {
  /** Enqueues a job. Returns its id, or null when it joined the same work that was already waiting or running. */
  schedule(type: JobType, opts: ScheduleOptions): number | null;
}

export interface JobContext {
  job: JobRow;
  payload: Record<string, unknown>;
}

export interface JobHandler {
  type: JobType;
  lane: JobLane;
  run(ctx: JobContext): Promise<void>;
  /** Called once when the job has failed for the last time. */
  onFailed?(job: JobRow, error: unknown): void;
}

/** Throw to fail a job immediately, without retries (e.g. bad credentials, unsupported content). */
export class PermanentJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentJobError';
  }
}

/** Throw to re-queue a job after `delayMs` without counting it as a failed attempt. */
export class DeferJob extends Error {
  constructor(readonly delayMs: number, message = 'deferred') {
    super(message);
    this.name = 'DeferJob';
  }
}
