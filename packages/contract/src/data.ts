import { z } from 'zod';
import { SessionNameSource } from './sessions';
import { SessionSource } from './common';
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

export const WipeRequest = z.object({ confirm: z.literal('WIPE') });
export type WipeRequest = z.infer<typeof WipeRequest>;
