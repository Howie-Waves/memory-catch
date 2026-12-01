import type { ItemKind } from '@memory-catch/contract';
import { placeholders } from '../db/database';

/** Item filters with dates already converted to epoch ms. */
export interface ItemFilterSpec {
  kind?: ItemKind[];
  tag?: string[];
  domain?: string;
  status?: 'active' | 'archived' | 'all';
  sessionId?: number;
  from?: number;
  to?: number;
}

export interface SqlFragment {
  clauses: string[];
  params: unknown[];
}

/** WHERE clauses for item filters (AND-combined). `alias` is the items table alias. */
export function itemFilterSql(filter: ItemFilterSpec, alias = 'i'): SqlFragment {
  const clauses: string[] = [];
  const params: unknown[] = [];
  const status = filter.status ?? 'active';
  if (status !== 'all') {
    clauses.push(`${alias}.status = ?`);
    params.push(status);
  }
  if (filter.kind?.length) {
    clauses.push(`${alias}.kind IN (${placeholders(filter.kind.length)})`);
    params.push(...filter.kind);
  }
  if (filter.domain) {
    const domain = filter.domain.toLowerCase().replace(/^www\./, '');
    clauses.push(`(${alias}.domain = ? OR ${alias}.domain LIKE ?)`);
    params.push(domain, `%.${domain}`);
  }
  for (const tag of filter.tag ?? []) {
    clauses.push(`EXISTS (SELECT 1 FROM item_tags ft WHERE ft.item_id = ${alias}.id AND ft.tag = ? COLLATE NOCASE)`);
    params.push(tag);
  }
  if (filter.sessionId !== undefined) {
    clauses.push(`EXISTS (SELECT 1 FROM captures fs WHERE fs.item_id = ${alias}.id AND fs.session_id = ?)`);
    params.push(filter.sessionId);
  }
  if (filter.from !== undefined || filter.to !== undefined) {
    clauses.push(
      `EXISTS (SELECT 1 FROM captures fc WHERE fc.item_id = ${alias}.id AND fc.captured_at >= ? AND fc.captured_at <= ?)`,
    );
    params.push(filter.from ?? 0, filter.to ?? Number.MAX_SAFE_INTEGER);
  }
  return { clauses, params };
}

export function whereSql(fragment: SqlFragment, extra: string[] = []): string {
  const all = [...fragment.clauses, ...extra];
  return all.length ? `WHERE ${all.join(' AND ')}` : '';
}

/**
 * Converts a date-like filter value to epoch ms. Date-only values (`2026-11-23`)
 * cover the whole day: `start` → 00:00:00.000, `end` → 23:59:59.999 (UTC).
 */
export function parseDateBound(value: string | undefined, bound: 'start' | 'end'): number | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return undefined;
  if (bound === 'end' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return ms + 24 * 60 * 60 * 1000 - 1;
  return ms;
}
