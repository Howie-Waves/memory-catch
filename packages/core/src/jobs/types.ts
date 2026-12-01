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
}

export interface JobScheduler {
  /** Enqueues a job (deduplicated per type+item while active). Returns the job id or null if already queued. */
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
