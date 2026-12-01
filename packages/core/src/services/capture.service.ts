import {
  CaptureRequest,
  isAutoExcluded,
  type CaptureRequestInput,
  type CaptureResponse,
  type CaptureResult,
  type CaptureTab,
  type ContentSource,
  type ItemMeta,
  type ItemSummary,
} from '@memory-catch/contract';
import { cleanTitle, guessKind, isPlaceholderTitle, titleFromUrl } from '../capture/heuristics';
import type { CoreContext } from '../context';
import { extractPdf, looksLikePdf } from '../extract/pdf';
import type { ItemPatch } from '../repo/items.repo';
import { parseJson, type ItemSummaryRow } from '../repo/rows';
import { badRequest, notFound } from '../util/errors';
import { normalizeWhitespace, sha1, wordCount } from '../util/text';
import { isCapturableUrl, normalizeUrl } from '../url/normalize';

/** Delay before the server downloads a PDF itself, giving the extension time to upload its copy. */
export const PDF_UPLOAD_GRACE_MS = 90_000;
/** A paper saved from its landing page (abstract only) gets its PDF's full text after this delay. */
export const PAPER_FULLTEXT_DELAY_MS = 20_000;
/** Landing pages shorter than this many words are treated as "abstract only". */
const ABSTRACT_ONLY_WORDS = 1500;
const MAX_FAVICON_CHARS = 20_000;

interface PreparedContent {
  text: string | null;
  textHash: string | null;
  truncated: boolean;
  source: ContentSource;
  extractState: 'done' | 'pending';
  meta: ItemMeta;
  lang: string | null;
  needsPdf: boolean;
  needsFetch: boolean;
  title?: string;
}

export interface ExtractedText {
  text: string;
  source: ContentSource;
  title?: string;
  lang?: string;
  meta?: ItemMeta;
}

function compactMeta(meta: ItemMeta): ItemMeta {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out as ItemMeta;
}

/** Fills missing meta keys from `extra`, never overwriting existing values. */
function mergeMeta(base: ItemMeta, extra: ItemMeta | undefined): ItemMeta {
  return compactMeta({ ...compactMeta(extra ?? {}), ...compactMeta(base) });
}

function cleanFavicon(url: string | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('chrome://') || url.startsWith('edge://')) return null;
  if (url.length > MAX_FAVICON_CHARS) return null;
  return url;
}


export class CaptureService {
  constructor(
    private readonly ctx: CoreContext,
    /** Settings for pages remembered automatically (excluded sites); omitted in narrow unit tests. */
    private readonly captureSettings: () => { excludedDomains: readonly string[] } = () => ({ excludedDomains: [] }),
  ) {}

  /** Stores a batch of tabs in one transaction. Safe to retry with the same clientSessionKey. */
  capture(input: CaptureRequestInput): CaptureResponse {
    const request = CaptureRequest.parse(input);
    const { repos, clock, scheduler } = this.ctx;
    const now = clock.now();
    const touched = new Set<number>();

    const response = repos.db.transaction((): CaptureResponse => {
      const existing = repos.sessions.findByKey(request.clientSessionKey);
      const sessionId =
        existing?.id ??
        repos.sessions.insert({
          name: request.sessionName ?? null,
          name_source: request.sessionName ? 'user' : 'none',
          source: request.source,
          client_session_key: request.clientSessionKey,
          created_at: now,
        });
      const results = request.tabs.map((tab, index) => this.captureTab(tab, index, sessionId, now, touched, request.source === 'auto'));
      return { sessionId, results };
    })();

    const session = repos.sessions.get(response.sessionId);
    // a day of automatically remembered pages is named by its date, not by the model
    if (session && session.name_source === 'none' && session.item_count >= 2 && request.source !== 'auto') {
      scheduler.schedule('name_session', { sessionId: response.sessionId, delayMs: 15_000 });
    }
    this.emitItems([...touched]);
    this.ctx.bus.emit({ type: 'session.updated', sessionId: response.sessionId });
    return response;
  }

  private captureTab(tab: CaptureTab, index: number, sessionId: number, now: number, touched: Set<number>, auto: boolean): CaptureResult {
    if (!isCapturableUrl(tab.url)) {
      return { index, itemId: null, status: 'skipped', needsPdfUpload: false, reason: 'restricted' };
    }
    if (this.isSelf(tab.url)) {
      return { index, itemId: null, status: 'skipped', needsPdfUpload: false, reason: 'self' };
    }
    if (auto && isAutoExcluded(tab.url, this.captureSettings().excludedDomains)) {
      return { index, itemId: null, status: 'skipped', needsPdfUpload: false, reason: 'excluded' };
    }
    const { repos } = this.ctx;
    const { urlKey, domain } = normalizeUrl(tab.url);
    const prepared = this.prepare(tab);
    const existing = repos.items.findByUrlKey(urlKey);
    if (existing && auto) {
      // read again: note the visit for pages remembered before; never touch pages the user saved on purpose
      if (existing.origin === 'auto' && repos.captures.insertIfAbsent(existing.id, sessionId, now, tab.tabMeta)) {
        repos.items.update(existing.id, { last_captured_at: now, last_session_id: sessionId, updated_at: now });
        touched.add(existing.id);
      }
      return { index, itemId: existing.id, status: 'updated', needsPdfUpload: false };
    }
    const itemId = existing ? this.updateExisting(existing, tab, prepared, sessionId, now) : this.insertNew(tab, prepared, urlKey, domain, sessionId, now, auto);
    touched.add(itemId);
    const row = repos.items.getSummaryRow(itemId)!;
    return {
      index,
      itemId,
      status: existing ? 'updated' : 'created',
      // also when the item so far only has a landing page's text: the PDF is the full paper
      needsPdfUpload: prepared.needsPdf && (!row.text_hash || row.content_source !== 'pdf'),
    };
  }

  private prepare(tab: CaptureTab): PreparedContent {
    const content = tab.content;
    const max = this.ctx.config.maxTextChars;
    if (content.kind === 'html') {
      const normalized = normalizeWhitespace(content.text);
      const text = normalized.slice(0, max);
      const meta = mergeMeta(
        compactMeta({
          byline: content.byline,
          siteName: content.siteName,
          publishedAt: content.publishedTime,
          description: content.excerpt,
        }),
        content.meta,
      );
      return {
        text: text || null,
        textHash: text ? sha1(text) : null,
        truncated: normalized.length > max,
        source: 'extension',
        extractState: 'done',
        meta,
        lang: content.lang?.slice(0, 20) ?? null,
        needsPdf: false,
        needsFetch: false,
        title: content.title,
      };
    }
    const base = { text: null, textHash: null, truncated: false, meta: {}, lang: null, extractState: 'pending' as const };
    if (content.kind === 'pdf') return { ...base, source: 'pdf', needsPdf: true, needsFetch: false };
    return { ...base, source: 'server_fetch', needsPdf: false, needsFetch: true };
  }

  private insertNew(
    tab: CaptureTab,
    prepared: PreparedContent,
    urlKey: string,
    domain: string,
    sessionId: number,
    now: number,
    auto: boolean,
  ): number {
    const { repos } = this.ctx;
    const cleaned = cleanTitle(tab.title || prepared.title || '', prepared.meta.siteName);
    // a loading tab shows its host or URL as title: show something readable until the page is fetched
    const title = cleaned && !isPlaceholderTitle(cleaned, tab.url) ? cleaned : titleFromUrl(tab.url);
    const id = repos.items.insert({
      url: tab.url,
      url_key: urlKey,
      title,
      domain,
      favicon_url: cleanFavicon(tab.favIconUrl),
      kind: guessKind(tab.url, domain, prepared.meta),
      summary: null,
      key_points: '[]',
      keywords: '[]',
      lang: prepared.lang,
      meta: JSON.stringify(prepared.meta),
      text: prepared.text,
      text_hash: prepared.textHash,
      text_truncated: prepared.truncated ? 1 : 0,
      word_count: prepared.text ? wordCount(prepared.text) : 0,
      content_source: prepared.source,
      note: tab.note?.trim() || null,
      status: 'active',
      origin: auto ? 'auto' : 'manual',
      extract_state: prepared.extractState,
      enrich_state: 'pending',
      embed_state: 'pending',
      enriched_hash: null,
      last_error: null,
      first_captured_at: now,
      last_captured_at: now,
      capture_count: 1,
      last_session_id: sessionId,
      open_count: 0,
      last_opened_at: null,
      updated_at: now,
    });
    repos.captures.insertIfAbsent(id, sessionId, now, tab.tabMeta);
    repos.items.syncFts(id);
    this.scheduleFor(id, prepared, true);
    this.scheduleFullPaper(id);
    return id;
  }

  private updateExisting(
    existing: ItemSummaryRow,
    tab: CaptureTab,
    prepared: PreparedContent,
    sessionId: number,
    now: number,
  ): number {
    const { repos } = this.ctx;
    const id = existing.id;
    const patch: ItemPatch = { updated_at: now };
    // a paper's landing page is a better link than its PDF: keep it when the PDF joins the item later
    const pdfJoinsPage = prepared.source === 'pdf' && Boolean(existing.text_hash) && existing.content_source !== 'pdf';
    if (!pdfJoinsPage) patch.url = tab.url;
    const newTitle = cleanTitle(tab.title || prepared.title || '', prepared.meta.siteName);
    if (newTitle && isPlaceholderTitle(existing.title, existing.url)) patch.title = newTitle;
    const favicon = cleanFavicon(tab.favIconUrl);
    if (favicon) patch.favicon_url = favicon;
    if (existing.status === 'archived') patch.status = 'active';
    // a page remembered automatically and now saved on purpose: it becomes a regular saved item
    const promoted = existing.origin === 'auto';
    if (promoted) patch.origin = 'manual';
    if (tab.note?.trim()) {
      patch.note = existing.note ? `${existing.note}\n${tab.note.trim()}` : tab.note.trim();
    }

    // the landing page must not replace the full text of the paper's PDF
    const keepPdfText =
      existing.content_source === 'pdf' && prepared.source !== 'pdf' && prepared.text !== null && existing.word_count > wordCount(prepared.text) * 1.5;
    let textChanged = false;
    if (keepPdfText) {
      patch.meta = JSON.stringify(mergeMeta(prepared.meta, parseJson<ItemMeta>(existing.meta, {})));
      if (!existing.lang && prepared.lang) patch.lang = prepared.lang;
    } else if (prepared.text && prepared.textHash !== existing.text_hash) {
      textChanged = true;
      Object.assign(patch, {
        text: prepared.text,
        text_hash: prepared.textHash,
        text_truncated: prepared.truncated ? 1 : 0,
        word_count: wordCount(prepared.text),
        content_source: prepared.source,
        extract_state: 'done',
        enrich_state: 'pending',
        embed_state: 'pending',
        last_error: null,
        lang: prepared.lang ?? existing.lang,
        meta: JSON.stringify(mergeMeta(prepared.meta, parseJson<ItemMeta>(existing.meta, {}))),
      } satisfies ItemPatch);
    } else if (!existing.text_hash && (prepared.needsPdf || prepared.needsFetch)) {
      patch.content_source = prepared.source;
      patch.extract_state = 'pending';
    }
    if (!existing.kind) {
      const kind = guessKind(tab.url, existing.domain, prepared.meta);
      if (kind) patch.kind = kind;
    }

    if (repos.captures.insertIfAbsent(id, sessionId, now, tab.tabMeta)) {
      patch.capture_count = existing.capture_count + 1;
      patch.last_captured_at = now;
      patch.last_session_id = sessionId;
    }
    repos.items.update(id, patch);
    repos.items.syncFts(id);

    if (textChanged) this.scheduleFor(id, prepared, true);
    else if (!existing.text_hash && (prepared.needsPdf || prepared.needsFetch)) this.scheduleFor(id, prepared, false);
    else if (promoted && existing.enrich_state === 'skipped') {
      repos.items.update(id, { enrich_state: 'pending' });
      this.ctx.scheduler.schedule('enrich', { itemId: id });
    }
    // the extension normally uploads the PDF; if it can't, the server fetches it
    if (pdfJoinsPage) this.ctx.scheduler.schedule('extract', { itemId: id, payload: { mode: 'pdf_fulltext', url: tab.url }, delayMs: PDF_UPLOAD_GRACE_MS });
    else this.scheduleFullPaper(id);
    return id;
  }

  /** Papers saved from their landing page get the full text of the PDF the page links to. */
  private scheduleFullPaper(itemId: number): void {
    const row = this.ctx.repos.items.getSummaryRow(itemId);
    if (!row || row.kind !== 'paper' || row.content_source === 'pdf' || !row.text_hash || row.word_count >= ABSTRACT_ONLY_WORDS) return;
    const pdfUrl = parseJson<ItemMeta>(row.meta, {}).pdfUrl;
    if (!pdfUrl || !/^https?:\/\//.test(pdfUrl)) return;
    this.ctx.scheduler.schedule('extract', { itemId, payload: { mode: 'pdf_fulltext', url: pdfUrl }, delayMs: PAPER_FULLTEXT_DELAY_MS });
  }

  private scheduleFor(itemId: number, prepared: PreparedContent, isNewContent: boolean): void {
    const { scheduler } = this.ctx;
    if (prepared.needsPdf) {
      scheduler.schedule('extract', { itemId, payload: { mode: 'pdf_wait' }, delayMs: PDF_UPLOAD_GRACE_MS });
      return;
    }
    if (prepared.needsFetch) {
      scheduler.schedule('extract', { itemId, payload: { mode: 'fetch' } });
      return;
    }
    if (isNewContent) {
      scheduler.schedule('enrich', { itemId });
      scheduler.schedule('embed', { itemId });
    }
  }

  /** Receives PDF bytes uploaded by the extension and extracts their text. */
  async attachPdf(itemId: number, bytes: Uint8Array): Promise<ItemSummary> {
    const row = this.ctx.repos.items.getSummaryRow(itemId);
    if (!row) throw notFound('条目');
    if (!looksLikePdf(bytes)) throw badRequest('上传的内容不是有效的 PDF 文件');
    const pdf = await extractPdf(bytes);
    this.applyExtractedText(itemId, {
      text: pdf.text,
      source: 'pdf',
      title: pdf.title,
      meta: compactMeta({ authors: pdf.author ? [pdf.author] : undefined }),
    });
    return this.ctx.repos.items.summaries([itemId])[0]!;
  }

  /** Stores text obtained after capture (PDF upload or server-side fetch) and schedules understanding. */
  applyExtractedText(itemId: number, extracted: ExtractedText): void {
    const { repos, clock, scheduler } = this.ctx;
    const row = repos.items.getSummaryRow(itemId);
    if (!row) return;
    const max = this.ctx.config.maxTextChars;
    const normalized = normalizeWhitespace(extracted.text);
    const text = normalized.slice(0, max);
    const hash = text ? sha1(text) : null;
    const patch: ItemPatch = {
      text: text || null,
      text_hash: hash,
      text_truncated: normalized.length > max ? 1 : 0,
      word_count: text ? wordCount(text) : 0,
      content_source: extracted.source,
      extract_state: 'done',
      last_error: null,
      updated_at: clock.now(),
      meta: JSON.stringify(mergeMeta(parseJson<ItemMeta>(row.meta, {}), extracted.meta)),
    };
    if (extracted.lang && !row.lang) patch.lang = extracted.lang;
    const title = extracted.title ? cleanTitle(extracted.title) : '';
    if (title && isPlaceholderTitle(row.title, row.url)) patch.title = title;
    const changed = hash !== row.text_hash;
    if (changed) {
      patch.enrich_state = 'pending';
      patch.embed_state = 'pending';
    }
    repos.items.update(itemId, patch);
    repos.items.syncFts(itemId);
    repos.jobs.cancelQueued('extract', itemId);
    if (changed) {
      scheduler.schedule('enrich', { itemId });
      scheduler.schedule('embed', { itemId });
    }
    this.emitItems([itemId]);
  }

  emitItems(ids: number[]): void {
    for (const item of this.ctx.repos.items.summaries(ids)) {
      this.ctx.bus.emit({ type: 'item.updated', item });
    }
  }

  private isSelf(url: string): boolean {
    try {
      const origin = new URL(url).origin;
      return this.ctx.config.selfOrigins.includes(origin);
    } catch {
      return false;
    }
  }
}
