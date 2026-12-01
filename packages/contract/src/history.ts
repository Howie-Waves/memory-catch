import { z } from 'zod';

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
