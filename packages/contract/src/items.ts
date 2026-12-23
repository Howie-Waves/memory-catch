import { z } from 'zod';
import { ContentSource, DateLike, ItemKind, ItemOrigin, ItemStatus, QueryFlag, StageState, TagName, csvArray, TextFormat } from './common';
import { HistoryEntry } from './history';

export const Processing = z.object({
  extract: StageState,
  enrich: StageState,
  embed: StageState,
  /** Last pipeline error, human readable. */
  error: z.string().nullable(),
});
export type Processing = z.infer<typeof Processing>;

export const ItemSummary = z.object({
  id: z.number().int(),
  url: z.string(),
  title: z.string(),
  domain: z.string(),
  faviconUrl: z.string().nullable(),
  kind: ItemKind.nullable(),
  summary: z.string().nullable(),
  tags: z.array(z.string()),
  note: z.string().nullable(),
  status: ItemStatus,
  origin: ItemOrigin,
  lang: z.string().nullable(),
  wordCount: z.number().int(),
  contentSource: ContentSource,
  processing: Processing,
  firstCapturedAt: z.string(),
  lastCapturedAt: z.string(),
  captureCount: z.number().int(),
  lastSessionId: z.number().int().nullable(),
  openCount: z.number().int(),
  lastOpenedAt: z.string().nullable(),
});
export type ItemSummary = z.infer<typeof ItemSummary>;

/** Metadata extracted from the page (OpenGraph, citation_* tags, PDF info …). */
export const ItemMeta = z
  .object({
    description: z.string().max(5000),
    siteName: z.string().max(300),
    byline: z.string().max(500),
    publishedAt: z.string().max(100),
    authors: z.array(z.string().max(300)).max(100),
    doi: z.string().max(300),
    pdfUrl: z.string().max(2000),
    journal: z.string().max(500),
    arxivId: z.string().max(100),
    canonicalUrl: z.string().max(2000),
    keywords: z.array(z.string().max(100)).max(100),
  })
  .partial();
export type ItemMeta = z.infer<typeof ItemMeta>;

export const ItemCapture = z.object({
  sessionId: z.number().int(),
  sessionName: z.string().nullable(),
  capturedAt: z.string(),
  groupTitle: z.string().nullable(),
});
export type ItemCapture = z.infer<typeof ItemCapture>;

export const TopicRef = z.object({ id: z.number().int(), name: z.string() });
export type TopicRef = z.infer<typeof TopicRef>;

export const ItemDetail = ItemSummary.extend({
  keyPoints: z.array(z.string()),
  keywords: z.array(z.string()),
  meta: ItemMeta,
  text: z.string().nullable(),
  textFormat: TextFormat,
  textTruncated: z.boolean(),
  captures: z.array(ItemCapture),
  /** The topic Memory-Catch sorted this page into, if any. */
  topic: TopicRef.nullable(),
});
export type ItemDetail = z.infer<typeof ItemDetail>;

export const ItemFilters = z.object({
  kind: csvArray(ItemKind),
  tag: csvArray(TagName),
  domain: z.string().max(300).optional(),
  status: z.enum(['active', 'archived', 'all']).default('active'),
  origin: csvArray(ItemOrigin),
  sessionId: z.coerce.number().int().positive().optional(),
  topicId: z.coerce.number().int().positive().optional(),
  from: DateLike.optional(),
  to: DateLike.optional(),
});
export type ItemFilters = z.infer<typeof ItemFilters>;
export type ItemFiltersInput = z.input<typeof ItemFilters>;

export const ListItemsQuery = ItemFilters.extend({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type ListItemsQuery = z.infer<typeof ListItemsQuery>;

export const ListItemsResponse = z.object({
  items: z.array(ItemSummary),
  nextCursor: z.string().nullable(),
});
export type ListItemsResponse = z.infer<typeof ListItemsResponse>;

export const SearchQuery = ItemFilters.extend({
  q: z.string().trim().min(1).max(500),
  /** Archived pages are out of the way, not forgotten: a search finds them too. */
  status: ItemFilters.shape.status.removeDefault().default('all'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  /** Take the words literally: do not read time, type or site out of the query. */
  literal: QueryFlag,
  /** Also look in the browsing history for pages that were never saved (default: yes). */
  history: QueryFlag,
});
export type SearchQuery = z.infer<typeof SearchQuery>;

export const MatchSource = z.enum(['keyword', 'semantic']);

export const SearchHit = z.object({
  item: ItemSummary,
  score: z.number(),
  /** Excerpt of the best-matching passage (original text, not segmented). */
  snippet: z.string().nullable(),
  /** Character ranges inside `snippet` that matched query terms. */
  highlights: z.array(z.tuple([z.number().int(), z.number().int()])),
  matchedBy: z.array(MatchSource),
});
export type SearchHit = z.infer<typeof SearchHit>;

/** What was read out of a query such as "上周看的那篇讲 KV cache 的论文". */
export const QueryInterpretation = z.object({
  /** The words that were actually searched for; empty when the query was only filters ("上周的论文"). */
  text: z.string(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  kinds: z.array(ItemKind),
  domain: z.string().nullable(),
  tags: z.array(z.string()),
  /** The pieces of the query that became filters, for showing them to the user. */
  parts: z.array(z.object({ type: z.enum(['time', 'kind', 'site', 'tag']), label: z.string(), match: z.string() })),
});
export type QueryInterpretation = z.infer<typeof QueryInterpretation>;

export const SearchResponse = z.object({
  hits: z.array(SearchHit),
  /** Pages from the browsing history that match and were never saved. */
  history: z.array(HistoryEntry),
  interpretation: QueryInterpretation,
  /** Nothing matched the time / type / site in the query, so they were left out for these results. */
  relaxed: z.boolean(),
  /** No page contains the words; these are only close in meaning. */
  loose: z.boolean(),
  /** Words worth highlighting in the found pages (including translations that matched). */
  terms: z.array(z.string()),
  tookMs: z.number(),
  /** Whether semantic (vector) search took part in this query. */
  semantic: z.boolean(),
});
export type SearchResponse = z.infer<typeof SearchResponse>;

export const PatchItemRequest = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  note: z.string().max(5000).nullable().optional(),
  tags: z.array(TagName).max(30).optional(),
  status: ItemStatus.optional(),
  kind: ItemKind.optional(),
});
export type PatchItemRequest = z.infer<typeof PatchItemRequest>;

export const BulkAction = z.enum(['archive', 'unarchive', 'delete', 'add_tags', 'remove_tags', 'reprocess']);
export type BulkAction = z.infer<typeof BulkAction>;

export const BulkItemsRequest = z.object({
  ids: z.array(z.number().int()).min(1).max(500),
  action: BulkAction,
  tags: z.array(TagName).max(30).optional(),
});
export type BulkItemsRequest = z.infer<typeof BulkItemsRequest>;

export const BulkItemsResponse = z.object({ affected: z.number().int() });
export type BulkItemsResponse = z.infer<typeof BulkItemsResponse>;

export const Facets = z.object({
  kinds: z.array(z.object({ kind: ItemKind, count: z.number().int() })),
  tags: z.array(z.object({ tag: z.string(), count: z.number().int() })),
  domains: z.array(z.object({ domain: z.string(), count: z.number().int() })),
});
export type Facets = z.infer<typeof Facets>;

export type ListItemsQueryInput = z.input<typeof ListItemsQuery>;
export type SearchQueryInput = z.input<typeof SearchQuery>;
