import type { Db } from '../db/database';
import { segmentForIndex } from '../text/segment';

export interface HistoryRow {
  id: number;
  url_key: string;
  url: string;
  title: string;
  domain: string;
  last_visit_at: number;
  visit_count: number;
}

export interface HistoryUpsert {
  urlKey: string;
  url: string;
  title: string;
  domain: string;
  lastVisitAt: number;
  visitCount: number;
}

/** Words of a URL for full-text search: host parts and decoded path segments ("trpl-zh-cn/ch17" → "trpl zh cn ch17"). */
function urlWords(url: string): string {
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    // keep as is
  }
  return decoded.replace(/^[a-z]+:\/\//i, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Mirror of the browser history: one row per page, newest visit and visit count kept. */
export class HistoryRepo {
  constructor(private readonly db: Db) {}

  upsert(entry: HistoryUpsert): void {
    const existing = this.db.prepare('SELECT id, title, last_visit_at, visit_count FROM history WHERE url_key = ?').get(entry.urlKey) as
      | { id: number; title: string; last_visit_at: number; visit_count: number }
      | undefined;
    const title = entry.title.trim() || existing?.title || '';
    if (existing) {
      this.db
        .prepare('UPDATE history SET url = ?, title = ?, last_visit_at = ?, visit_count = ? WHERE id = ?')
        .run(entry.url, title, Math.max(existing.last_visit_at, entry.lastVisitAt), Math.max(existing.visit_count, entry.visitCount), existing.id);
      if (title !== existing.title) {
        this.db.prepare('DELETE FROM history_fts WHERE rowid = ?').run(existing.id);
        this.insertFts(existing.id, title, entry.url);
      }
      return;
    }
    const id = Number(
      this.db
        .prepare('INSERT INTO history (url_key, url, title, domain, last_visit_at, visit_count) VALUES (?, ?, ?, ?, ?, ?)')
        .run(entry.urlKey, entry.url, title, entry.domain, entry.lastVisitAt, Math.max(1, entry.visitCount)).lastInsertRowid,
    );
    this.insertFts(id, title, entry.url);
  }

  private insertFts(id: number, title: string, url: string): void {
    this.db.prepare('INSERT INTO history_fts (rowid, title, url) VALUES (?, ?, ?)').run(id, segmentForIndex(title), segmentForIndex(urlWords(url)));
  }

  /** Full-text matches (titles weigh more than links), newest first among equals. */
  search(ftsQuery: string, opts: { from?: number; to?: number; limit: number }): HistoryRow[] {
    try {
      return this.db
        .prepare(
          `SELECT h.* FROM history_fts f JOIN history h ON h.id = f.rowid
           WHERE history_fts MATCH ? AND h.last_visit_at >= ? AND h.last_visit_at <= ?
           ORDER BY bm25(history_fts, 4.0, 1.0), h.last_visit_at DESC LIMIT ?`,
        )
        .all(ftsQuery, opts.from ?? 0, opts.to ?? Number.MAX_SAFE_INTEGER, opts.limit) as HistoryRow[];
    } catch {
      return []; // unusual query syntax: no matches rather than an error
    }
  }

  recent(opts: { from?: number; to?: number; limit: number }): HistoryRow[] {
    return this.db
      .prepare('SELECT * FROM history WHERE last_visit_at >= ? AND last_visit_at <= ? ORDER BY last_visit_at DESC LIMIT ?')
      .all(opts.from ?? 0, opts.to ?? Number.MAX_SAFE_INTEGER, opts.limit) as HistoryRow[];
  }

  get(ids: number[]): HistoryRow[] {
    if (!ids.length) return [];
    return this.db.prepare(`SELECT * FROM history WHERE id IN (${ids.map(() => '?').join(', ')})`).all(...ids) as HistoryRow[];
  }

  count(): number {
    return this.db.prepare('SELECT COUNT(*) FROM history').pluck().get() as number;
  }

  /** Drops visits older than `before` (epoch ms). */
  prune(before: number): number {
    return this.db.prepare('DELETE FROM history WHERE last_visit_at < ?').run(before).changes;
  }
}
