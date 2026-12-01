import type { Db } from '../db/database';
import type { SessionRow } from './rows';

export interface SessionListRow extends SessionRow {
  item_count: number;
}

export class SessionsRepo {
  constructor(private readonly db: Db) {}

  get(id: number): SessionListRow | undefined {
    return this.db
      .prepare(
        `SELECT s.*, (SELECT COUNT(*) FROM captures c WHERE c.session_id = s.id) AS item_count
         FROM sessions s WHERE s.id = ?`,
      )
      .get(id) as SessionListRow | undefined;
  }

  findByKey(key: string): SessionRow | undefined {
    return this.db.prepare('SELECT * FROM sessions WHERE client_session_key = ?').get(key) as SessionRow | undefined;
  }

  insert(values: Omit<SessionRow, 'id'>): number {
    const result = this.db
      .prepare(
        `INSERT INTO sessions (name, name_source, source, client_session_key, created_at)
         VALUES (@name, @name_source, @source, @client_session_key, @created_at)`,
      )
      .run(values);
    return Number(result.lastInsertRowid);
  }

  rename(id: number, name: string, source: 'user' | 'ai'): void {
    this.db.prepare('UPDATE sessions SET name = ?, name_source = ? WHERE id = ?').run(name, source, id);
  }

  list(opts: { before?: { createdAt: number; id: number }; limit: number; from?: number; to?: number }): SessionListRow[] {
    const clauses = ['EXISTS (SELECT 1 FROM captures c WHERE c.session_id = s.id)'];
    const params: unknown[] = [];
    if (opts.before) {
      clauses.push('(s.created_at < ? OR (s.created_at = ? AND s.id < ?))');
      params.push(opts.before.createdAt, opts.before.createdAt, opts.before.id);
    }
    if (opts.from !== undefined) {
      clauses.push('s.created_at >= ?');
      params.push(opts.from);
    }
    if (opts.to !== undefined) {
      clauses.push('s.created_at <= ?');
      params.push(opts.to);
    }
    return this.db
      .prepare(
        `SELECT s.*, (SELECT COUNT(*) FROM captures c WHERE c.session_id = s.id) AS item_count
         FROM sessions s WHERE ${clauses.join(' AND ')}
         ORDER BY s.created_at DESC, s.id DESC LIMIT ?`,
      )
      .all(...params, opts.limit) as SessionListRow[];
  }

  /** Item ids of a session in capture order. */
  itemIds(sessionId: number, limit = 1000): number[] {
    return this.db
      .prepare('SELECT item_id FROM captures WHERE session_id = ? ORDER BY captured_at, id LIMIT ?')
      .pluck()
      .all(sessionId, limit) as number[];
  }

  count(): number {
    return this.db
      .prepare('SELECT COUNT(*) FROM sessions s WHERE EXISTS (SELECT 1 FROM captures c WHERE c.session_id = s.id)')
      .pluck()
      .get() as number;
  }

  all(): SessionRow[] {
    return this.db.prepare('SELECT * FROM sessions ORDER BY id').all() as SessionRow[];
  }
}
