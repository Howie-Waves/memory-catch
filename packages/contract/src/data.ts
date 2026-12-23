import { z } from 'zod';
import { SessionNameSource } from './sessions';
import { DateLike, SessionSource } from './common';
import { ItemDetail } from './items';
import { ConversationDetail } from './chat';

export const ExportedSession = z.object({
  id: z.number().int(),
  name: z.string().nullable(),
  nameSource: SessionNameSource,
  source: SessionSource,
  createdAt: z.string(),
  itemIds: z.array(z.number().int()),
});
export type ExportedSession = z.infer<typeof ExportedSession>;

/** Full, portable dump of the user's data (GET /export). */
export const ExportDocument = z.object({
  format: z.literal('memory-catch-export'),
  version: z.literal(1),
  exportedAt: z.string(),
  items: z.array(ItemDetail),
  sessions: z.array(ExportedSession),
  conversations: z.array(ConversationDetail),
});
export type ExportDocument = z.infer<typeof ExportDocument>;

/**
 * What POST /import accepts: an export file of this or an earlier version. Fields added later are optional here,
 * so old files keep working.
 */
export const ImportDocument = z.object({
  format: z.literal('memory-catch-export'),
  version: z.literal(1),
  items: z.array(ItemDetail.partial().extend({ id: z.number().int(), url: z.string().min(1).max(8192), title: z.string().max(5000) }).loose()),
  sessions: z.array(ExportedSession).default([]),
  conversations: z.array(z.object({ id: z.string(), title: z.string(), createdAt: z.string(), updatedAt: z.string(), messages: z.array(z.unknown()) }).loose()).default([]),
});
export type ImportDocument = z.infer<typeof ImportDocument>;

export const ImportResult = z.object({
  added: z.number().int(),
  /** Already in the library: left as they are. */
  existing: z.number().int(),
  /** Not web pages (bookmarklets, files …). */
  skipped: z.number().int(),
  conversations: z.number().int(),
});
export type ImportResult = z.infer<typeof ImportResult>;

/** Bookmarks, a OneTab list or any list of links. */
export const ImportLinksRequest = z.object({
  name: z.string().trim().max(200).optional(),
  links: z
    .array(
      z.object({
        url: z.string().min(1).max(8192),
        title: z.string().max(1000).default(''),
        addedAt: DateLike.optional(),
        /** Folder names, kept as tags. */
        tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
      }),
    )
    .min(1)
    .max(10_000),
  /** Download the pages in the background, so their text can be searched too. */
  fetchContent: z.boolean().default(true),
});
export type ImportLinksRequest = z.infer<typeof ImportLinksRequest>;
export type ImportLinksRequestInput = z.input<typeof ImportLinksRequest>;

export const Backup = z.object({ name: z.string(), createdAt: z.string(), bytes: z.number().int() });
export type Backup = z.infer<typeof Backup>;
export const BackupsResponse = z.object({
  /** Newest first. */
  backups: z.array(Backup),
  dir: z.string(),
});
export type BackupsResponse = z.infer<typeof BackupsResponse>;
export const RestoreBackupRequest = z.object({ confirm: z.literal('RESTORE') });

export const WipeRequest = z.object({ confirm: z.literal('WIPE') });
export type WipeRequest = z.infer<typeof WipeRequest>;
