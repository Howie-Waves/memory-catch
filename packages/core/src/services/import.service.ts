import {
  ImportDocument,
  ImportLinksRequest,
  ItemMeta,
  type ExportedSession,
  type ImportResult,
  type ItemKind,
  type UIMessage,
} from '@memory-catch/contract';
import { cleanTitle, guessKind, isPlaceholderTitle, titleFromUrl } from '../capture/heuristics';
import type { CoreContext } from '../context';
import { LOW_PRIORITY } from '../jobs/types';
import type { NewItemRow } from '../repo/items.repo';
import { isCapturableUrl, normalizeUrl } from '../url/normalize';
import { plainText } from '../text/structure';
import { badRequest } from '../util/errors';
import { newId } from '../util/ids';
import { sha1, wordCount } from '../util/text';

type ImportedItem = ImportDocument['items'][number];

/** Brings in an earlier export, or bookmarks and link lists. Adds what is new and never changes what is there. */
export class ImportService {
  constructor(private readonly ctx: CoreContext) {}

  importDocument(input: unknown): ImportResult {
    const doc = ImportDocument.parse(input);
    const { repos } = this.ctx;
    const result: ImportResult = { added: 0, existing: 0, skipped: 0, conversations: 0 };
    /** Id in the file → id here. */
    const ids = new Map<number, number>();
    const fresh = new Map<number, ImportedItem>();
    repos.db.transaction(() => {
      for (const item of doc.items) {
        if (!isCapturableUrl(item.url)) {
          result.skipped++;
          continue;
        }
        const { urlKey, domain } = normalizeUrl(item.url);
        const known = repos.items.findByUrlKey(urlKey);
        if (known) {
          ids.set(item.id, known.id);
          result.existing++;
          continue;
        }
        const id = repos.items.insert(this.toRow(item, urlKey, domain));
        ids.set(item.id, id);
        fresh.set(id, item);
        repos.items.setUserTags(id, (item.tags ?? []).map(String));
        result.added++;
      }
      this.importSessions(doc.sessions, ids, fresh);
      result.conversations = this.importConversations(doc.conversations, ids);
      for (const [id, item] of fresh) {
        repos.items.syncFts(id);
        this.scheduleIndexing(id, item);
      }
    })();
    this.changed();
    return result;
  }

  importLinks(input: unknown): ImportResult {
    const { name, links, fetchContent } = ImportLinksRequest.parse(input);
    const { repos, clock, scheduler } = this.ctx;
    const now = clock.now();
    const result: ImportResult = { added: 0, existing: 0, skipped: 0, conversations: 0 };
    repos.db.transaction(() => {
      let sessionId: number | null = null;
      for (const link of links) {
        if (!isCapturableUrl(link.url)) {
          result.skipped++;
          continue;
        }
        const { urlKey, domain } = normalizeUrl(link.url);
        if (repos.items.findByUrlKey(urlKey)) {
          result.existing++;
          continue;
        }
        const addedAt = Math.min(now, link.addedAt ? Date.parse(link.addedAt) : now);
        const title = cleanTitle(link.title);
        sessionId ??= repos.sessions.insert({ name: name ?? null, name_source: name ? 'user' : 'none', source: 'import', client_session_key: newId('import'), created_at: now });
        const id = repos.items.insert({
          ...EMPTY_ITEM,
          url: link.url,
          url_key: urlKey,
          title: title && !isPlaceholderTitle(title, link.url) ? title : titleFromUrl(link.url),
          domain,
          kind: guessKind(link.url, domain),
          content_source: fetchContent ? 'server_fetch' : 'none',
          origin: 'import',
          extract_state: fetchContent ? 'pending' : 'skipped',
          enrich_state: 'skipped',
          first_captured_at: addedAt,
          last_captured_at: addedAt,
          last_session_id: sessionId,
          updated_at: now,
        });
        repos.captures.insertIfAbsent(id, sessionId, addedAt, undefined);
        repos.items.setUserTags(id, link.tags);
        repos.items.syncFts(id);
        if (fetchContent) scheduler.schedule('extract', { itemId: id, payload: { mode: 'fetch' }, priority: LOW_PRIORITY });
        // found by title and meaning right away; indexed again once its text is there
        scheduler.schedule('embed', { itemId: id, priority: LOW_PRIORITY });
        result.added++;
      }
    })();
    this.changed();
    return result;
  }

  private toRow(item: ImportedItem, urlKey: string, domain: string): NewItemRow {
    const now = this.ctx.clock.now();
    const time = (value: string | null | undefined, fallback: number) => {
      const ms = value ? Date.parse(value) : NaN;
      return Number.isNaN(ms) ? fallback : Math.min(ms, now);
    };
    const text = item.text?.trim() ? item.text.slice(0, this.ctx.config.maxTextChars) : null;
    const last = time(item.lastCapturedAt, now);
    const meta = ItemMeta.safeParse(item.meta ?? {});
    return {
      ...EMPTY_ITEM,
      url: item.url,
      url_key: urlKey,
      title: item.title.trim() || titleFromUrl(item.url),
      domain,
      favicon_url: item.faviconUrl ?? null,
      kind: (item.kind as ItemKind | null | undefined) ?? guessKind(item.url, domain),
      summary: item.summary ?? null,
      key_points: JSON.stringify(item.keyPoints ?? []),
      keywords: JSON.stringify(item.keywords ?? []),
      lang: item.lang ?? null,
      meta: JSON.stringify(meta.success ? meta.data : {}),
      text,
      text_format: item.textFormat ?? 'plain',
      text_hash: text ? sha1(text) : null,
      text_truncated: item.textTruncated ? 1 : 0,
      word_count: text ? wordCount(plainText(text, item.textFormat ?? 'plain')) : 0,
      content_source: item.contentSource ?? 'none',
      note: item.note ?? null,
      status: item.status ?? 'active',
      origin: item.origin ?? 'manual',
      extract_state: text ? 'done' : 'skipped',
      enrich_state: item.summary ? 'done' : 'skipped',
      enriched_hash: item.summary && text ? sha1(text) : null,
      first_captured_at: Math.min(last, time(item.firstCapturedAt, last)),
      last_captured_at: last,
      capture_count: Math.max(1, item.captureCount ?? 1),
      open_count: Math.max(0, item.openCount ?? 0),
      last_opened_at: item.lastOpenedAt ? time(item.lastOpenedAt, now) : null,
      updated_at: now,
    };
  }

  private importSessions(sessions: ExportedSession[], ids: Map<number, number>, fresh: Map<number, ImportedItem>): void {
    const { repos, clock } = this.ctx;
    const placed = new Set<number>();
    for (const session of sessions) {
      const members = session.itemIds.flatMap((old) => {
        const id = ids.get(old);
        return id !== undefined && fresh.has(id) ? [id] : [];
      });
      if (!members.length) continue;
      const createdAt = Number.isNaN(Date.parse(session.createdAt)) ? clock.now() : Date.parse(session.createdAt);
      const key = `import:${sha1(`${session.id}|${session.createdAt}|${session.name ?? ''}`)}`;
      const sessionId =
        repos.sessions.findByKey(key)?.id ??
        repos.sessions.insert({ name: session.name, name_source: session.nameSource, source: session.source, client_session_key: key, created_at: createdAt });
      for (const id of members) {
        const capture = fresh.get(id)?.captures?.find((c) => c.sessionId === session.id);
        const at = capture ? Date.parse(capture.capturedAt) : NaN;
        repos.captures.insertIfAbsent(id, sessionId, Number.isNaN(at) ? createdAt : at, capture?.groupTitle ? { groupTitle: capture.groupTitle } : undefined);
        repos.items.update(id, { last_session_id: sessionId });
        placed.add(id);
      }
    }
    // every page belongs to a session: without one, filtering by time would never find it
    const loose = [...fresh.keys()].filter((id) => !placed.has(id));
    if (!loose.length) return;
    const sessionId = repos.sessions.insert({ name: null, name_source: 'none', source: 'import', client_session_key: newId('import'), created_at: clock.now() });
    for (const id of loose) {
      const row = repos.items.getSummaryRow(id)!;
      repos.captures.insertIfAbsent(id, sessionId, row.last_captured_at, undefined);
      repos.items.update(id, { last_session_id: sessionId });
    }
  }

  private importConversations(conversations: ImportDocument['conversations'], ids: Map<number, number>): number {
    const { conversations: repo } = this.ctx.repos;
    let added = 0;
    // answers cite pages by number, and the numbers have changed
    const recite = (text: string) => text.replace(/\[#(\d+)\]/g, (mark, old: string) => (ids.has(Number(old)) ? `[#${ids.get(Number(old))}]` : mark));
    for (const conversation of conversations) {
      if (repo.get(conversation.id)) continue;
      const created = Date.parse(conversation.createdAt) || this.ctx.clock.now();
      repo.create({ id: conversation.id, title: conversation.title, tabs_hash: null, focus: null, created_at: created, updated_at: Date.parse(conversation.updatedAt) || created });
      for (const raw of conversation.messages) {
        const message = raw as Partial<UIMessage>;
        if ((message.role !== 'user' && message.role !== 'assistant') || typeof message.text !== 'string') continue;
        const id = newId('m');
        const at = Date.parse(message.createdAt ?? '') || created;
        const ui = {
          id,
          role: message.role,
          text: recite(message.text),
          createdAt: new Date(at).toISOString(),
          citationIds: (message.citations ?? []).flatMap((item) => ids.get(item.id) ?? []),
          actions: [], // proposals from back then cannot be confirmed any more
          toolTrace: message.toolTrace ?? [],
          status: message.status ?? 'complete',
          error: message.error ?? null,
        };
        repo.addMessage({ id, conversation_id: conversation.id, role: message.role, ui: JSON.stringify(ui), llm: null, provider_key: null, created_at: at });
      }
      added++;
    }
    return added;
  }

  private scheduleIndexing(itemId: number, item: ImportedItem): void {
    const { scheduler } = this.ctx;
    scheduler.schedule('embed', { itemId, priority: LOW_PRIORITY });
    // saved on purpose but the model had not got to it yet
    const waiting = item.processing?.enrich === 'pending' || item.processing?.enrich === 'running' || item.processing?.enrich === 'failed';
    if (!item.summary && waiting && (item.origin ?? 'manual') === 'manual') {
      this.ctx.repos.items.update(itemId, { enrich_state: 'pending' });
      scheduler.schedule('enrich', { itemId, priority: LOW_PRIORITY });
    }
  }

  /** One event for everything: thousands of single updates would only slow the screen down. */
  private changed(): void {
    this.ctx.bus.emit({ type: 'settings.changed' });
  }
}

const EMPTY_ITEM = {
  favicon_url: null,
  kind: null,
  summary: null,
  key_points: '[]',
  keywords: '[]',
  lang: null,
  meta: '{}',
  text: null,
  text_format: 'plain',
  text_hash: null,
  text_truncated: 0,
  word_count: 0,
  content_source: 'none',
  note: null,
  status: 'active',
  origin: 'manual',
  extract_state: 'skipped',
  enrich_state: 'skipped',
  embed_state: 'pending',
  enriched_hash: null,
  last_error: null,
  capture_count: 1,
  last_session_id: null,
  open_count: 0,
  last_opened_at: null,
} satisfies Partial<NewItemRow>;

/** Reads a JSON body that claims to be an export file, with a message the user can act on. */
export function assertExportFile(input: unknown): void {
  if (!input || typeof input !== 'object' || (input as { format?: unknown }).format !== 'memory-catch-export') {
    throw badRequest('这不是 Memory-Catch 导出的文件');
  }
}
