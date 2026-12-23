import type { ItemKind, ItemOrigin } from '@memory-catch/contract';
import { placeholders } from '../db/database';

/** Item filters with dates already converted to epoch ms. */
export interface ItemFilterSpec {
  kind?: ItemKind[];
  tag?: string[];
  /** Any of these sites (subdomains included). */
  domains?: string[];
  status?: 'active' | 'archived' | 'all';
  origin?: ItemOrigin[];
  sessionId?: number;
  topicId?: number;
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
  if (filter.domains?.length) {
    const site = domainSql(filter.domains, `${alias}.domain`);
    clauses.push(site.clauses[0]!);
    params.push(...site.params);
  }
  if (filter.origin?.length) {
    clauses.push(`${alias}.origin IN (${placeholders(filter.origin.length)})`);
    params.push(...filter.origin);
  }
  if (filter.topicId !== undefined) {
    clauses.push(`EXISTS (SELECT 1 FROM item_topics it WHERE it.item_id = ${alias}.id AND it.topic_id = ?)`);
    params.push(filter.topicId);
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

/** One clause: the column is one of these sites or a subdomain of one. */
export function domainSql(domains: string[], column: string): SqlFragment {
  const clean = domains.map((d) => d.toLowerCase().replace(/^www\./, ''));
  return {
    clauses: [`(${clean.map(() => `${column} = ? OR ${column} LIKE ?`).join(' OR ')})`],
    params: clean.flatMap((d) => [d, `%.${d}`]),
  };
}

/** LIKE pattern for "contains this text", to use with ESCAPE '\\'. */
export const containsPattern = (text: string): string => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

export function whereSql(fragment: SqlFragment, extra: string[] = []): string {
  const all = [...fragment.clauses, ...extra];
  return all.length ? `WHERE ${all.join(' AND ')}` : '';
}

/**
 * Converts a date-like filter value to epoch ms. Date-only values (`2026-11-23`) mean the user's own day —
 * the service runs on their computer — from its first (`start`) to its last (`end`) millisecond.
 */
export function parseDateBound(value: string | undefined, bound: 'start' | 'end'): number | undefined {
  if (!value) return undefined;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (day) {
    const [year, month, date] = [Number(day[1]), Number(day[2]) - 1, Number(day[3])];
    return bound === 'start' ? new Date(year, month, date).getTime() : new Date(year, month, date + 1).getTime() - 1;
  }
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? undefined : ms;
}
