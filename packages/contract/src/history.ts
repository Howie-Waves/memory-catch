import { z } from 'zod';
import { DateLike } from './common';

/** One page from the browser history (titles and links only; no page content). */
export const HistoryEntryInput = z.object({
  url: z.string().max(8192),
  title: z.string().max(1000).default(''),
  /** epoch ms */
  lastVisitAt: z.number(),
  visitCount: z.number().int().min(0).default(1),
});
export type HistoryEntryInput = z.input<typeof HistoryEntryInput>;

export const HistorySyncRequest = z.object({ entries: z.array(HistoryEntryInput).max(2000) });
export type HistorySyncRequest = z.infer<typeof HistorySyncRequest>;
export type HistorySyncRequestInput = z.input<typeof HistorySyncRequest>;

export const HistorySyncResponse = z.object({
  stored: z.number().int(),
  /** Entries left out (excluded sites, search result pages, Memory-Catch itself). */
  skipped: z.number().int(),
});
export type HistorySyncResponse = z.infer<typeof HistorySyncResponse>;

/** A page the user visited, as mirrored from the browser. */
export const HistoryEntry = z.object({
  id: z.number().int(),
  url: z.string(),
  title: z.string(),
  domain: z.string(),
  lastVisitAt: z.string(),
  visitCount: z.number().int(),
  /** The saved copy of this page, when there is one. */
  itemId: z.number().int().nullable(),
});
export type HistoryEntry = z.infer<typeof HistoryEntry>;

export const ListHistoryQuery = z.object({
  q: z.string().trim().max(300).optional(),
  domain: z.string().max(300).optional(),
  from: DateLike.optional(),
  to: DateLike.optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(60),
});
export type ListHistoryQuery = z.infer<typeof ListHistoryQuery>;
export type ListHistoryQueryInput = z.input<typeof ListHistoryQuery>;

export const ListHistoryResponse = z.object({
  entries: z.array(HistoryEntry),
  nextCursor: z.string().nullable(),
  /** Pages in the whole mirror, not just this list. */
  total: z.number().int(),
});
export type ListHistoryResponse = z.infer<typeof ListHistoryResponse>;

/** Saves pages from the history to the library; the service downloads their text. */
export const SaveHistoryRequest = z.object({ ids: z.array(z.number().int()).min(1).max(100) });
export type SaveHistoryRequest = z.infer<typeof SaveHistoryRequest>;

/** Removes pages from the mirror: some of them, or everything from one site. */
export const ForgetHistoryRequest = z
  .object({
    ids: z.array(z.number().int()).max(1000).optional(),
    domain: z.string().trim().min(1).max(300).optional(),
    /** With `domain`: also never record this site again. */
    exclude: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.ids?.length) || Boolean(v.domain), { message: 'ids or domain is required' });
export type ForgetHistoryRequest = z.infer<typeof ForgetHistoryRequest>;

export const ForgetHistoryResponse = z.object({ removed: z.number().int() });
export type ForgetHistoryResponse = z.infer<typeof ForgetHistoryResponse>;
