import { z } from 'zod';
import { ItemSummary } from './items';
import { EmbedderStatus, JobsStatus } from './stats';

/** Events pushed on GET /events (Server-Sent Events). `event:` is the type, `data:` the JSON object. */
export const ServerEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('item.updated'), item: ItemSummary }),
  z.object({ type: z.literal('item.deleted'), id: z.number().int() }),
  z.object({ type: z.literal('session.updated'), sessionId: z.number().int() }),
  z.object({ type: z.literal('jobs.status'), jobs: JobsStatus }),
  z.object({ type: z.literal('embedder.status'), embedder: EmbedderStatus }),
  z.object({ type: z.literal('settings.changed') }),
  z.object({ type: z.literal('topics.updated') }),
  /** A browser extension asked to connect, or was allowed or removed. */
  z.object({ type: z.literal('extensions.changed') }),
]);
export type ServerEvent = z.infer<typeof ServerEvent>;
export type ServerEventType = ServerEvent['type'];
