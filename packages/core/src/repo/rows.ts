import type {
  ContentSource,
  ItemCapture,
  ItemDetail,
  ItemKind,
  ItemMeta,
  ItemOrigin,
  ItemStatus,
  ItemSummary,
  StageState,
  TextFormat,
  TopicRef,
} from '@memory-catch/contract';
import { toIso } from '../util/clock';

export interface ItemRow {
  id: number;
  url: string;
  url_key: string;
  title: string;
  domain: string;
  favicon_url: string | null;
  kind: string | null;
  summary: string | null;
  key_points: string;
  keywords: string;
  lang: string | null;
  meta: string;
  text: string | null;
  text_format: string;
  text_hash: string | null;
  text_truncated: number;
  word_count: number;
  content_source: string;
  note: string | null;
  status: string;
  origin: string;
  extract_state: string;
  enrich_state: string;
  embed_state: string;
  enriched_hash: string | null;
  last_error: string | null;
  first_captured_at: number;
  last_captured_at: number;
  capture_count: number;
  last_session_id: number | null;
  open_count: number;
  last_opened_at: number | null;
  snoozed_until: number | null;
  updated_at: number;
}

/** Every column except the (potentially huge) `text`. */
export type ItemSummaryRow = Omit<ItemRow, 'text'>;

export const SUMMARY_COLUMNS = [
  'id',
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
] as const;

export const summaryColumns = (alias = 'i') => SUMMARY_COLUMNS.map((c) => `${alias}.${c}`).join(', ');

export interface SessionRow {
  id: number;
  name: string | null;
  name_source: string;
  source: string;
  client_session_key: string | null;
  created_at: number;
}

export interface JobRow {
  id: number;
  type: string;
  priority: number;
  item_id: number | null;
  session_id: number | null;
  payload: string;
  state: 'queued' | 'running' | 'done' | 'failed';
  attempts: number;
  max_attempts: number;
  run_after: number;
  last_error: string | null;
  created_at: number;
  updated_at: number;
  /** 1 = asked for again while it was running: run once more afterwards. */
  rerun: number;
}

export interface ConversationRow {
  id: string;
  title: string;
  tabs_hash: string | null;
  /** JSON ChatFocus: the page or topic the conversation is about. */
  focus: string | null;
  created_at: number;
  updated_at: number;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  seq: number;
  role: 'user' | 'assistant';
  ui: string;
  llm: string | null;
  provider_key: string | null;
  created_at: number;
}

export function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export function toSummary(row: ItemSummaryRow, tags: string[]): ItemSummary {
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    domain: row.domain,
    faviconUrl: row.favicon_url,
    kind: (row.kind as ItemKind | null) ?? null,
    summary: row.summary,
    tags,
    note: row.note,
    status: row.status as ItemStatus,
    origin: row.origin as ItemOrigin,
    lang: row.lang,
    wordCount: row.word_count,
    contentSource: row.content_source as ContentSource,
    processing: {
      extract: row.extract_state as StageState,
      enrich: row.enrich_state as StageState,
      embed: row.embed_state as StageState,
      error: row.last_error,
    },
    firstCapturedAt: toIso(row.first_captured_at),
    lastCapturedAt: toIso(row.last_captured_at),
    captureCount: row.capture_count,
    lastSessionId: row.last_session_id,
    openCount: row.open_count,
    lastOpenedAt: row.last_opened_at === null ? null : toIso(row.last_opened_at),
  };
}

export function toDetail(row: ItemRow, tags: string[], captures: ItemCapture[], topic: TopicRef | null, maxText: number): ItemDetail {
  const text = row.text ?? null;
  const truncatedForResponse = text !== null && text.length > maxText;
  return {
    ...toSummary(row, tags),
    keyPoints: parseJson<string[]>(row.key_points, []),
    keywords: parseJson<string[]>(row.keywords, []),
    meta: parseJson<ItemMeta>(row.meta, {}),
    text: truncatedForResponse ? text.slice(0, maxText) : text,
    textFormat: row.text_format as TextFormat,
    textTruncated: truncatedForResponse || row.text_truncated === 1,
    captures,
    topic,
  };
}
