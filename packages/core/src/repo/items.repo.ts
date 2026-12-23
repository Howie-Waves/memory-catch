import type { ItemSummary } from '@memory-catch/contract';
import { placeholders, type Db } from '../db/database';
import { segmentForIndex } from '../text/segment';
import { itemFilterSql, whereSql, type ItemFilterSpec, containsPattern } from './filters';
import { parseJson, summaryColumns, toSummary, type ItemRow, type ItemSummaryRow } from './rows';

export type NewItemRow = Omit<ItemRow, 'id' | 'snoozed_until'>;
export type ItemPatch = Partial<Omit<ItemRow, 'id'>>;

const UPDATABLE = new Set<keyof ItemRow>([
  'url',
  'url_key',
  'title',
  'domain',
  'favicon_url',
  'kind',
  'summary',
  'key_points',
  'keywords',
  'lang',
  'meta',
  'text',
  'text_format',
  'text_hash',
  'text_truncated',
  'word_count',
  'content_source',
  'note',
  'status',
  'origin',
  'extract_state',
  'enrich_state',
  'embed_state',
  'enriched_hash',
  'last_error',
  'first_captured_at',
  'last_captured_at',
  'capture_count',
  'last_session_id',
  'open_count',
  'last_opened_at',
  'snoozed_until',
  'updated_at',
]);

/** Setting that remembers the highest number of a deleted page. */
const HIGHEST_ID = 'items.highestId';

export interface ListCursor {
  lastCapturedAt: number;
  id: number;
}

export function encodeCursor(c: ListCursor): string {
  return `${c.lastCapturedAt}_${c.id}`;
}

export function decodeCursor(value: string | undefined): ListCursor | undefined {
  if (!value) return undefined;
  const [a, b] = value.split('_');
  const lastCapturedAt = Number(a);
  const id = Number(b);
  if (!Number.isFinite(lastCapturedAt) || !Number.isFinite(id)) return undefined;
  return { lastCapturedAt, id };
}

export class ItemsRepo {
  constructor(private readonly db: Db) {}

  getRow(id: number): ItemRow | undefined {
    return this.db.prepare('SELECT * FROM items WHERE id = ?').get(id) as ItemRow | undefined;
  }

  getSummaryRow(id: number): ItemSummaryRow | undefined {
    return this.db.prepare(`SELECT ${summaryColumns()} FROM items i WHERE i.id = ?`).get(id) as ItemSummaryRow | undefined;
  }

  findByUrlKey(urlKey: string): ItemSummaryRow | undefined {
    return this.db.prepare(`SELECT ${summaryColumns()} FROM items i WHERE i.url_key = ?`).get(urlKey) as
      | ItemSummaryRow
      | undefined;
  }

  getText(id: number): string | null {
    const row = this.db.prepare('SELECT text FROM items WHERE id = ?').get(id) as { text: string | null } | undefined;
    return row?.text ?? null;
  }

  insert(values: NewItemRow): number {
    const columns = Object.keys(values);
    // numbers are never given out twice: conversations cite pages by number, also pages deleted since
    const next = this.db
      .prepare(
        `SELECT MAX(COALESCE((SELECT MAX(id) FROM items), 0), COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = '${HIGHEST_ID}'), 0)) + 1`,
      )
      .pluck()
      .get() as number;
    this.db
      .prepare(`INSERT INTO items (id, ${columns.join(', ')}) VALUES (${placeholders(columns.length + 1)})`)
      .run(next, ...columns.map((c) => values[c as keyof NewItemRow]));
    return next;
  }

  update(id: number, patch: ItemPatch): void {
    const columns = Object.keys(patch).filter((c) => UPDATABLE.has(c as keyof ItemRow));
    if (!columns.length) return;
    this.db
      .prepare(`UPDATE items SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
      .run(...columns.map((c) => patch[c as keyof ItemPatch]), id);
  }

  delete(id: number): boolean {
    if (!this.db.prepare('DELETE FROM items WHERE id = ?').run(id).changes) return false;
    this.db
      .prepare(
        `INSERT INTO settings (key, value) VALUES ('${HIGHEST_ID}', ?)
         ON CONFLICT(key) DO UPDATE SET value = MAX(CAST(value AS INTEGER), CAST(excluded.value AS INTEGER))`,
      )
      .run(String(id));
    return true;
  }

  // ---- tags -------------------------------------------------------------

  tags(id: number): { tag: string; source: 'ai' | 'user' }[] {
    return this.db.prepare('SELECT tag, source FROM item_tags WHERE item_id = ? ORDER BY rowid').all(id) as {
      tag: string;
      source: 'ai' | 'user';
    }[];
  }

  tagsFor(ids: number[]): Map<number, string[]> {
    const map = new Map<number, string[]>();
    for (const id of ids) map.set(id, []);
    if (!ids.length) return map;
    const rows = this.db
      .prepare(`SELECT item_id, tag FROM item_tags WHERE item_id IN (${placeholders(ids.length)}) ORDER BY rowid`)
      .all(...ids) as { item_id: number; tag: string }[];
    for (const row of rows) map.get(row.item_id)?.push(row.tag);
    return map;
  }

  /** User edit: the list becomes the complete set of tags. */
  setUserTags(id: number, tags: string[]): void {
    const unique = dedupeTags(tags);
    this.db.prepare('DELETE FROM item_tags WHERE item_id = ?').run(id);
    const insert = this.db.prepare("INSERT OR IGNORE INTO item_tags (item_id, tag, source) VALUES (?, ?, 'user')");
    for (const tag of unique) insert.run(id, tag);
  }

  /** Enrichment: replaces previous AI tags, never touches user tags. */
  setAiTags(id: number, tags: string[]): void {
    this.db.prepare("DELETE FROM item_tags WHERE item_id = ? AND source = 'ai'").run(id);
    const insert = this.db.prepare("INSERT OR IGNORE INTO item_tags (item_id, tag, source) VALUES (?, ?, 'ai')");
    for (const tag of dedupeTags(tags)) insert.run(id, tag);
  }

  addTags(id: number, tags: string[]): void {
    const insert = this.db.prepare("INSERT OR IGNORE INTO item_tags (item_id, tag, source) VALUES (?, ?, 'user')");
    for (const tag of dedupeTags(tags)) insert.run(id, tag);
  }

  removeTags(id: number, tags: string[]): void {
    const del = this.db.prepare('DELETE FROM item_tags WHERE item_id = ? AND tag = ? COLLATE NOCASE');
    for (const tag of tags) del.run(id, tag);
  }

  topTags(limit: number): string[] {
    return this.db
      .prepare(
        `SELECT t.tag FROM item_tags t JOIN items i ON i.id = t.item_id WHERE i.status = 'active'
         GROUP BY t.tag COLLATE NOCASE ORDER BY COUNT(*) DESC, t.tag LIMIT ?`,
      )
      .pluck()
      .all(limit) as string[];
  }

  // ---- full-text index ---------------------------------------------------

  /** Rebuilds the item's row in `items_fts` from its current fields and tags. */
  syncFts(id: number): void {
    const row = this.db.prepare('SELECT title, summary, keywords, note, url FROM items WHERE id = ?').get(id) as
      | Pick<ItemRow, 'title' | 'summary' | 'keywords' | 'note' | 'url'>
      | undefined;
    this.db.prepare('DELETE FROM items_fts WHERE rowid = ?').run(id);
    if (!row) return;
    const tags = this.tags(id).map((t) => t.tag);
    const keywords = parseJson<string[]>(row.keywords, []);
    this.db
      .prepare('INSERT INTO items_fts (rowid, title, summary, keywords, tags, note, url) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(
        id,
        segmentForIndex(row.title),
        segmentForIndex(row.summary),
        segmentForIndex(keywords.join(' ')),
        segmentForIndex(tags.join(' ')),
        segmentForIndex(row.note),
        row.url.replace(/[^\p{L}\p{N}]+/gu, ' ').toLowerCase(),
      );
  }

  // ---- queries -------------------------------------------------------------

  list(filter: ItemFilterSpec, cursor: ListCursor | undefined, limit: number): ItemSummaryRow[] {
    const fragment = itemFilterSql(filter);
    const extra: string[] = [];
    if (cursor) {
      extra.push('(i.last_captured_at < ? OR (i.last_captured_at = ? AND i.id < ?))');
      fragment.params.push(cursor.lastCapturedAt, cursor.lastCapturedAt, cursor.id);
    }
    return this.db
      .prepare(
        `SELECT ${summaryColumns()} FROM items i ${whereSql(fragment, extra)}
         ORDER BY i.last_captured_at DESC, i.id DESC LIMIT ?`,
      )
      .all(...fragment.params, limit) as ItemSummaryRow[];
  }

  ids(filter: ItemFilterSpec): number[] {
    const fragment = itemFilterSql(filter);
    return this.db.prepare(`SELECT i.id FROM items i ${whereSql(fragment)}`).pluck().all(...fragment.params) as number[];
  }

  /** Items whose title contains exactly this text, latest first. */
  titled(text: string, limit: number): number[] {
    return this.db.prepare("SELECT id FROM items WHERE title LIKE ? ESCAPE '\\' ORDER BY last_captured_at DESC LIMIT ?").pluck().all(containsPattern(text), limit) as number[];
  }

  kinds(ids: number[]): { id: number; kind: string | null }[] {
    if (!ids.length) return [];
    return this.db.prepare(`SELECT id, kind FROM items WHERE id IN (${placeholders(ids.length)})`).all(...ids) as { id: number; kind: string | null }[];
  }

  count(filter: ItemFilterSpec): number {
    const fragment = itemFilterSql(filter);
    return this.db.prepare(`SELECT COUNT(*) FROM items i ${whereSql(fragment)}`).pluck().get(...fragment.params) as number;
  }

  summaries(ids: number[]): ItemSummary[] {
    if (!ids.length) return [];
    const rows = this.db
      .prepare(`SELECT ${summaryColumns()} FROM items i WHERE i.id IN (${placeholders(ids.length)})`)
      .all(...ids) as ItemSummaryRow[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const tags = this.tagsFor(ids);
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [toSummary(row, tags.get(id) ?? [])] : [];
    });
  }

  toSummaries(rows: ItemSummaryRow[]): ItemSummary[] {
    const tags = this.tagsFor(rows.map((r) => r.id));
    return rows.map((row) => toSummary(row, tags.get(row.id) ?? []));
  }

  facets(): {
    kinds: { kind: string; count: number }[];
    tags: { tag: string; count: number }[];
    domains: { domain: string; count: number }[];
  } {
    const kinds = this.db
      .prepare(
        `SELECT kind, COUNT(*) AS count FROM items WHERE status = 'active' AND kind IS NOT NULL
         GROUP BY kind ORDER BY count DESC`,
      )
      .all() as { kind: string; count: number }[];
    const tags = this.db
      .prepare(
        `SELECT t.tag AS tag, COUNT(*) AS count FROM item_tags t JOIN items i ON i.id = t.item_id
         WHERE i.status = 'active' GROUP BY t.tag COLLATE NOCASE ORDER BY count DESC, t.tag LIMIT 60`,
      )
      .all() as { tag: string; count: number }[];
    const domains = this.db
      .prepare(
        `SELECT domain, COUNT(*) AS count FROM items WHERE status = 'active' AND domain != ''
         GROUP BY domain ORDER BY count DESC, domain LIMIT 40`,
      )
      .all() as { domain: string; count: number }[];
    return { kinds, tags, domains };
  }

  countByStatus(): { total: number; active: number; archived: number } {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(status = 'active'), 0) AS active,
                COALESCE(SUM(status = 'archived'), 0) AS archived
         FROM items`,
      )
      .get() as { total: number; active: number; archived: number };
    return row;
  }

  /** The topic a page was sorted into. */
  topicOf(id: number): { id: number; name: string } | null {
    const row = this.db.prepare('SELECT t.id, t.name FROM item_topics it JOIN topics t ON t.id = it.topic_id WHERE it.item_id = ?').get(id) as
      | { id: number; name: string }
      | undefined;
    return row ?? null;
  }

  /** Active pages, the most recently captured first. */
  recency(): number[] {
    return this.db.prepare("SELECT id FROM items WHERE status = 'active' ORDER BY last_captured_at DESC, id DESC").pluck().all() as number[];
  }

  recentIds(since: number, limit: number): number[] {
    return this.db
      .prepare("SELECT id FROM items WHERE status = 'active' AND last_captured_at >= ? ORDER BY last_captured_at DESC, id DESC LIMIT ?")
      .pluck()
      .all(since, limit) as number[];
  }

  /** Titles and keywords of all active pages, for naming topics. */
  labelSources(): Pick<ItemRow, 'id' | 'title' | 'keywords'>[] {
    return this.db.prepare("SELECT id, title, keywords FROM items WHERE status = 'active'").all() as Pick<ItemRow, 'id' | 'title' | 'keywords'>[];
  }

  allTags(): Map<number, string[]> {
    const map = new Map<number, string[]>();
    for (const row of this.db.prepare('SELECT item_id, tag FROM item_tags ORDER BY rowid').all() as { item_id: number; tag: string }[]) {
      const tags = map.get(row.item_id);
      if (tags) tags.push(row.tag);
      else map.set(row.item_id, [row.tag]);
    }
    return map;
  }

  /** Active pages saved long ago and not opened since, that the user has not put off. */
  forgotten(opts: { savedBefore: number; openedBefore: number; now: number }): Pick<ItemRow, 'id' | 'origin'>[] {
    return this.db
      .prepare(
        `SELECT id, origin FROM items WHERE status = 'active' AND last_captured_at < ?
         AND (last_opened_at IS NULL OR last_opened_at < ?) AND (snoozed_until IS NULL OR snoozed_until <= ?)`,
      )
      .all(opts.savedBefore, opts.openedBefore, opts.now) as Pick<ItemRow, 'id' | 'origin'>[];
  }

  /** Active pages that share at least two tags with this one (or its only tag), the most first. */
  sharingTags(id: number, limit: number): { id: number; shared: number; total: number }[] {
    return this.db
      .prepare(
        `SELECT i.id, COUNT(*) AS shared, (SELECT COUNT(*) FROM item_tags WHERE item_id = ?) AS total
         FROM item_tags mine JOIN item_tags theirs ON theirs.tag = mine.tag AND theirs.item_id != mine.item_id
         JOIN items i ON i.id = theirs.item_id AND i.status = 'active'
         WHERE mine.item_id = ? GROUP BY i.id HAVING shared >= MIN(2, total) ORDER BY shared DESC, i.last_captured_at DESC LIMIT ?`,
      )
      .all(id, id, limit) as { id: number; shared: number; total: number }[];
  }

  sumOpens(): number {
    return this.db.prepare('SELECT COALESCE(SUM(open_count), 0) FROM items').pluck().get() as number;
  }

  idsWhere(sql: string, ...params: unknown[]): number[] {
    return this.db.prepare(`SELECT id FROM items WHERE ${sql}`).pluck().all(...params) as number[];
  }
}

export function dedupeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().replace(/^#/, '').slice(0, 40);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}
