import type { JobsStatus } from '@memory-catch/contract';
import { placeholders, type Db } from '../db/database';
import { parseJson, type JobRow } from './rows';

export interface EnqueueOptions {
  type: string;
  priority?: number;
  itemId?: number | null;
  sessionId?: number | null;
  payload?: Record<string, unknown>;
  runAfter?: number;
  maxAttempts?: number;
}

export class JobsRepo {
  constructor(private readonly db: Db) {}

  /**
   * Inserts a job. When the same work is already waiting, the two are merged; when it is running right now,
   * it runs once more afterwards — what it is working on may already be out of date (the page's text arrived
   * while the old version was being read). Returns the new id, or null when it joined an existing job.
   */
  enqueue(opts: EnqueueOptions, now: number): number | null {
    return this.db.transaction(() => (this.join(opts, now) ? null : this.insert(opts, now)))();
  }

  private join(opts: EnqueueOptions, now: number): boolean {
    const target = opts.itemId ?? opts.sessionId;
    if (target === undefined || target === null) return false;
    const column = opts.itemId !== undefined && opts.itemId !== null ? 'item_id' : 'session_id';
    const active = this.db
      .prepare(`SELECT id, state, payload, priority, run_after, rerun FROM jobs WHERE type = ? AND ${column} = ? AND state IN ('queued', 'running')`)
      .get(opts.type, target) as Pick<JobRow, 'id' | 'state' | 'payload' | 'priority' | 'run_after' | 'rerun'> | undefined;
    if (!active) return false;
    const waiting = active.state === 'queued';
    const payload = JSON.stringify({ ...(waiting || active.rerun ? parseJson(active.payload, {}) : {}), ...opts.payload });
    const runAfter = waiting ? Math.min(active.run_after, opts.runAfter ?? now) : (opts.runAfter ?? now);
    this.db
      .prepare('UPDATE jobs SET payload = ?, run_after = ?, priority = ?, rerun = ?, attempts = CASE WHEN ? THEN 0 ELSE attempts END, updated_at = ? WHERE id = ?')
      .run(payload, runAfter, Math.min(active.priority, opts.priority ?? 50), waiting ? 0 : 1, waiting ? 1 : 0, now, active.id);
    return true;
  }

  private insert(opts: EnqueueOptions, now: number): number | null {
    const result = this.db
      .prepare(
        `INSERT OR IGNORE INTO jobs (type, priority, item_id, session_id, payload, state, attempts, max_attempts,
                                     run_after, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?, ?)`,
      )
      .run(
        opts.type,
        opts.priority ?? 50,
        opts.itemId ?? null,
        opts.sessionId ?? null,
        JSON.stringify(opts.payload ?? {}),
        opts.maxAttempts ?? 3,
        opts.runAfter ?? now,
        now,
        now,
      );
    return result.changes > 0 ? Number(result.lastInsertRowid) : null;
  }

  /** Atomically claims the next ready job among `types`. */
  claimNext(types: string[], now: number): JobRow | undefined {
    if (!types.length) return undefined;
    return this.db
      .prepare(
        `UPDATE jobs SET state = 'running', attempts = attempts + 1, updated_at = ?
         WHERE id = (
           SELECT id FROM jobs WHERE state = 'queued' AND run_after <= ? AND type IN (${placeholders(types.length)})
           ORDER BY priority, run_after, id LIMIT 1
         )
         RETURNING *`,
      )
      .get(now, now, ...types) as JobRow | undefined;
  }

  /** Marks a job as done, or puts it back in the queue when it was asked for again in the meantime. */
  complete(id: number, now: number): void {
    if (this.requeueIfAsked(id, now)) return;
    this.db.prepare("UPDATE jobs SET state = 'done', last_error = NULL, updated_at = ? WHERE id = ?").run(now, id);
  }

  /** Returns true when the job was asked for again while it ran: it starts over with a fresh set of attempts. */
  requeueIfAsked(id: number, now: number): boolean {
    return (
      this.db
        .prepare("UPDATE jobs SET state = 'queued', attempts = 0, rerun = 0, last_error = NULL, updated_at = ? WHERE id = ? AND rerun = 1")
        .run(now, id).changes > 0
    );
  }

  retry(id: number, error: string, runAfter: number, now: number): void {
    this.db
      .prepare("UPDATE jobs SET state = 'queued', last_error = ?, run_after = ?, updated_at = ? WHERE id = ?")
      .run(error, runAfter, now, id);
  }

  fail(id: number, error: string, now: number): void {
    this.db.prepare("UPDATE jobs SET state = 'failed', last_error = ?, updated_at = ? WHERE id = ?").run(error, now, id);
  }

  /** Crash recovery: anything left "running" by a previous process goes back to the queue. */
  resetRunning(now: number): number {
    return this.db.prepare("UPDATE jobs SET state = 'queued', rerun = 0, updated_at = ? WHERE state = 'running'").run(now).changes;
  }

  setAttempts(id: number, attempts: number): void {
    this.db.prepare('UPDATE jobs SET attempts = ? WHERE id = ?').run(attempts, id);
  }

  get(id: number): JobRow | undefined {
    return this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined;
  }

  /** Makes queued jobs of these types due now (e.g. when the model is reachable again). */
  advance(types: string[], now: number): number {
    if (!types.length) return 0;
    return this.db
      .prepare(`UPDATE jobs SET run_after = ? WHERE state = 'queued' AND run_after > ? AND type IN (${placeholders(types.length)})`)
      .run(now, now, ...types).changes;
  }

  nextRunAfter(types: string[]): number | undefined {
    if (!types.length) return undefined;
    const value = this.db
      .prepare(`SELECT MIN(run_after) FROM jobs WHERE state = 'queued' AND type IN (${placeholders(types.length)})`)
      .pluck()
      .get(...types) as number | null;
    return value ?? undefined;
  }

  status(): JobsStatus {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(state = 'queued'), 0) AS queued,
                COALESCE(SUM(state = 'running'), 0) AS running,
                COALESCE(SUM(state = 'failed'), 0) AS failed
         FROM jobs`,
      )
      .get() as JobsStatus;
    return row;
  }

  activeForItem(itemId: number): JobRow[] {
    return this.db
      .prepare("SELECT * FROM jobs WHERE item_id = ? AND state IN ('queued', 'running') ORDER BY id")
      .all(itemId) as JobRow[];
  }

  cancelQueued(type: string, itemId: number): void {
    this.db.prepare("DELETE FROM jobs WHERE type = ? AND item_id = ? AND state = 'queued'").run(type, itemId);
  }

  /** Housekeeping: forgets jobs that finished before these moments (epoch ms). */
  prune(before: { done: number; failed: number }): number {
    return this.db
      .prepare("DELETE FROM jobs WHERE (state = 'done' AND updated_at < ?) OR (state = 'failed' AND updated_at < ?)")
      .run(before.done, before.failed).changes;
  }

  clearFailed(type: string, itemId: number): void {
    this.db.prepare("DELETE FROM jobs WHERE type = ? AND item_id = ? AND state = 'failed'").run(type, itemId);
  }
}
