import { z } from 'zod';
import { DateLike, SessionSource } from './common';
import { ItemSummary } from './items';

export const SessionNameSource = z.enum(['none', 'user', 'ai']);
export type SessionNameSource = z.infer<typeof SessionNameSource>;

export const Session = z.object({
  id: z.number().int(),
  name: z.string().nullable(),
  nameSource: SessionNameSource,
  source: SessionSource,
  createdAt: z.string(),
  itemCount: z.number().int(),
  /** First few items, for compact previews. */
  preview: z.array(ItemSummary),
});
export type Session = z.infer<typeof Session>;

export const SessionDetail = Session.omit({ preview: true }).extend({
  items: z.array(ItemSummary),
});
export type SessionDetail = z.infer<typeof SessionDetail>;

export const ListSessionsQuery = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  previewSize: z.coerce.number().int().min(0).max(50).default(8),
  from: DateLike.optional(),
  to: DateLike.optional(),
});
export type ListSessionsQuery = z.infer<typeof ListSessionsQuery>;

export const ListSessionsResponse = z.object({
  sessions: z.array(Session),
  nextCursor: z.string().nullable(),
});
export type ListSessionsResponse = z.infer<typeof ListSessionsResponse>;

export const PatchSessionRequest = z.object({
  name: z.string().trim().min(1).max(200),
});
export type PatchSessionRequest = z.infer<typeof PatchSessionRequest>;

export type ListSessionsQueryInput = z.input<typeof ListSessionsQuery>;
