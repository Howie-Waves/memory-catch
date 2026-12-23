import type { Db } from '../db/database';
import { segmentForIndex } from '../text/segment';
import { containsPattern, domainSql } from './filters';

export interface HistoryRow {
  id: number;
  url_key: string;
  url: string;
  title: string;
  domain: string;
  last_visit_at: number;
  visit_count: number;
  /** The saved copy of the page, when there is one. */
  item_id: number | null;
}

export interface HistoryUpsert {
  urlKey: string;
  url: string;
  title: string;
  domain: string;
  lastVisitAt: number;
  visitCount: number;
}

export interface HistoryFilter {
  from?: number;
  to?: number;
  domains?: string[];
  /** Only pages that are not in the library. */
  unsaved?: boolean;
}

export interface HistoryCursor {
  lastVisitAt: number;
  id: number;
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

function filterSql(filter: HistoryFilter): { sql: string; params: unknown[] } {
  const clauses = ['h.last_visit_at >= ?', 'h.last_visit_at <= ?'];
  const params: unknown[] = [filter.from ?? 0, filter.to ?? Number.MAX_SAFE_INTEGER];
  if (filter.domains?.length) {
    const site = domainSql(filter.domains, 'h.domain');
    clauses.push(site.clauses[0]!);
    params.push(...site.params);
  }
  if (filter.unsaved) clauses.push('i.id IS NULL');
  return { sql: clauses.join(' AND '), params };
}

const FROM = 'FROM history h LEFT JOIN items i ON i.url_key = h.url_key';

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

  /** Ids of all pages matching an FTS expression. */
  matching(fts: string): Set<number> {
    try {
      return new Set(this.db.prepare('SELECT rowid FROM history_fts WHERE history_fts MATCH ?').pluck().all(fts) as number[]);
    } catch {
      return new Set(); // unusual query syntax: no matches rather than an error
    }
  }

  /** Full-text matches, best first (titles weigh more than links). */
  search(fts: string, filter: HistoryFilter, limit: number): HistoryRow[] {
    const where = filterSql(filter);
    try {
      return this.db
        .prepare(
          `SELECT h.*, i.id AS item_id FROM history_fts f JOIN history h ON h.id = f.rowid LEFT JOIN items i ON i.url_key = h.url_key
           WHERE history_fts MATCH ? AND ${where.sql} ORDER BY bm25(history_fts, 4.0, 1.0), h.last_visit_at DESC LIMIT ?`,
        )
        .all(fts, ...where.params, limit) as HistoryRow[];
    } catch {
      return [];
    }
  }

  /** Pages whose title contains exactly this text, latest visits first. */
  titled(text: string, filter: HistoryFilter, limit: number): HistoryRow[] {
    const where = filterSql(filter);
    return this.db
      .prepare(`SELECT h.*, i.id AS item_id ${FROM} WHERE h.title LIKE ? ESCAPE '\\' AND ${where.sql} ORDER BY h.last_visit_at DESC LIMIT ?`)
      .all(containsPattern(text), ...where.params, limit) as HistoryRow[];
  }

  /** Newest visits first. */
  list(filter: HistoryFilter, cursor: HistoryCursor | undefined, limit: number): HistoryRow[] {
    const where = filterSql(filter);
    const after = cursor ? ' AND (h.last_visit_at < ? OR (h.last_visit_at = ? AND h.id < ?))' : '';
    return this.db
      .prepare(`SELECT h.*, i.id AS item_id ${FROM} WHERE ${where.sql}${after} ORDER BY h.last_visit_at DESC, h.id DESC LIMIT ?`)
      .all(...where.params, ...(cursor ? [cursor.lastVisitAt, cursor.lastVisitAt, cursor.id] : []), limit) as HistoryRow[];
  }

  get(ids: number[]): HistoryRow[] {
    if (!ids.length) return [];
    return this.db.prepare(`SELECT h.*, i.id AS item_id ${FROM} WHERE h.id IN (${ids.map(() => '?').join(', ')})`).all(...ids) as HistoryRow[];
  }

  count(): number {
    return this.db.prepare('SELECT COUNT(*) FROM history').pluck().get() as number;
  }

  delete(ids: number[]): number {
    const remove = this.db.prepare('DELETE FROM history WHERE id = ?');
    return ids.reduce((count, id) => count + remove.run(id).changes, 0);
  }

  deleteSite(domain: string): number {
    const site = domainSql([domain], 'domain');
    return this.db.prepare(`DELETE FROM history WHERE ${site.clauses[0]}`).run(...site.params).changes;
  }

  /** Drops visits older than `before` (epoch ms). */
  prune(before: number): number {
    return this.db.prepare('DELETE FROM history WHERE last_visit_at < ?').run(before).changes;
  }
}
