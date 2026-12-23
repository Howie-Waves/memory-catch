import { z } from 'zod';
import { ITEM_KINDS } from './constants';

export { APP_NAME, API_VERSION, API_BASE, DEFAULT_PORT, EXTENSION_TOKEN_HEADER, ITEM_KINDS, MCP_PATH } from './constants';

/** What kind of resource a saved page is. */
export const ItemKind = z.enum(ITEM_KINDS);
export type ItemKind = z.infer<typeof ItemKind>;

/** Processing state of one pipeline stage (extract / enrich / embed). */
export const StageState = z.enum(['pending', 'running', 'done', 'failed', 'skipped']);
export type StageState = z.infer<typeof StageState>;

/**
 * How a capture session was started. 'auto' = pages the extension remembered while the user read them,
 * 'history' = saved from the browsing history, 'import' = bookmarks, a link list or an export file.
 */
export const SessionSource = z.enum(['tab', 'window', 'idle', 'selection', 'agent', 'context_menu', 'link', 'auto', 'history', 'import']);
export type SessionSource = z.infer<typeof SessionSource>;

/** 'markdown': headings, lists, quotes, tables and code are marked; all other characters are just text. */
export const TextFormat = z.enum(['plain', 'markdown']);
export type TextFormat = z.infer<typeof TextFormat>;

/** 'auto': remembered while the user read it; 'manual': caught on purpose; 'import': came in with an import. */
export const ItemOrigin = z.enum(['manual', 'auto', 'import']);
export type ItemOrigin = z.infer<typeof ItemOrigin>;

export const ItemStatus = z.enum(['active', 'archived']);
export type ItemStatus = z.infer<typeof ItemStatus>;

export const ContentSource = z.enum(['extension', 'server_fetch', 'pdf', 'none']);
export type ContentSource = z.infer<typeof ContentSource>;

/** A date or date-time string that `Date.parse` understands (e.g. `2026-11-23` or an ISO timestamp). */
export const DateLike = z
  .string()
  .max(64)
  .refine((s) => !Number.isNaN(Date.parse(s)), { message: 'invalid date' });

export const TagName = z.string().trim().min(1).max(40);

/** Accepts `a,b,c`, a repeated query param (array) or nothing. */
export function csvArray<T extends z.ZodType>(item: T) {
  return z.preprocess((value) => {
    if (value === undefined || value === null || value === '') return undefined;
    const list = Array.isArray(value) ? value : [value];
    return list
      .flatMap((v) => String(v).split(','))
      .map((v) => v.trim())
      .filter(Boolean);
  }, z.array(item).optional());
}

/** A yes/no query parameter: `1`, `true`, `0`, `false`. */
export const QueryFlag = z.preprocess((value) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (value === '1' || value === 'true') return true;
  if (value === '0' || value === 'false') return false;
  return value;
}, z.boolean().optional());

export const HttpUrl = z
  .string()
  .trim()
  .max(500)
  .refine((s) => {
    try {
      const u = new URL(s);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, { message: 'must be an http(s) URL' });

export const ErrorCode = z.enum([
  'bad_request',
  'not_found',
  'forbidden',
  'conflict',
  'payload_too_large',
  'unsupported_media_type',
  'llm_not_configured',
  'llm_error',
  'conversation_too_long',
  /** A browser extension the user has not allowed yet. */
  'extension_not_paired',
  'internal',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ErrorBody = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

export const OkResponse = z.object({ ok: z.literal(true) });
export type OkResponse = z.infer<typeof OkResponse>;
