import type { ItemCapture, TabMeta } from '@memory-catch/contract';
import type { Db } from '../db/database';
import { toIso } from '../util/clock';
import { parseJson } from './rows';

export class CapturesRepo {
  constructor(private readonly db: Db) {}

  /** Returns true when a new capture row was created (first time this item appears in this session). */
  insertIfAbsent(itemId: number, sessionId: number, capturedAt: number, tabMeta: TabMeta | undefined): boolean {
    const result = this.db
      .prepare(
        `INSERT OR IGNORE INTO captures (item_id, session_id, captured_at, tab_meta, closed)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(itemId, sessionId, capturedAt, JSON.stringify(tabMeta ?? {}), tabMeta?.closed ? 1 : 0);
    return result.changes > 0;
  }

  forItem(itemId: number): ItemCapture[] {
    const rows = this.db
      .prepare(
        `SELECT c.session_id, s.name AS session_name, c.captured_at, c.tab_meta
         FROM captures c JOIN sessions s ON s.id = c.session_id
         WHERE c.item_id = ? ORDER BY c.captured_at DESC`,
      )
      .all(itemId) as { session_id: number; session_name: string | null; captured_at: number; tab_meta: string }[];
    return rows.map((r) => ({
      sessionId: r.session_id,
      sessionName: r.session_name,
      capturedAt: toIso(r.captured_at),
      groupTitle: parseJson<TabMeta>(r.tab_meta, {}).groupTitle ?? null,
    }));
  }

  /** When pages were captured since then, and how the session was started. */
  since(from: number): { captured_at: number; source: string }[] {
    return this.db
      .prepare('SELECT c.captured_at, s.source FROM captures c JOIN sessions s ON s.id = c.session_id WHERE c.captured_at >= ?')
      .all(from) as { captured_at: number; source: string }[];
  }

  countClosed(): number {
    return this.db.prepare('SELECT COUNT(*) FROM captures WHERE closed = 1').pluck().get() as number;
  }

  countItemsSince(since: number): number {
    return this.db
      .prepare('SELECT COUNT(DISTINCT item_id) FROM captures WHERE captured_at >= ?')
      .pluck()
      .get(since) as number;
  }
}
