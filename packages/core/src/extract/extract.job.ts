import type { CoreContext } from '../context';
import { LOW_PRIORITY, PermanentJobError, type JobHandler } from '../jobs/types';
import type { CaptureService } from '../services/capture.service';
import { parseJson } from '../repo/rows';
import { errorMessage } from '../util/errors';
import { wordCount } from '../util/text';
import { fetchResource, type FetchOptions } from './fetcher';
import { extractHtml } from './html';
import { extractPdf } from './pdf';

/** After its quick retries, a page that could not be downloaded is tried again later (flaky networks heal). */
export const SLOW_RETRY_MS = [10 * 60_000, 60 * 60_000, 6 * 60 * 60_000, 24 * 60 * 60_000];

function laterText(ms: number): string {
  return ms >= 24 * 60 * 60_000 ? `${Math.round(ms / (24 * 60 * 60_000))} 天` : ms >= 60 * 60_000 ? `${Math.round(ms / (60 * 60_000))} 小时` : `${Math.round(ms / 60_000)} 分钟`;
}

/**
 * Gets text for items the browser could not read: PDFs that were never
 * uploaded and tabs that were discarded or captured as bare links.
 */
export function createExtractHandler(
  ctx: CoreContext,
  capture: CaptureService,
  fetchOptions: FetchOptions = {},
): JobHandler {
  async function download(itemId: number, url: string): Promise<void> {
    // a whole PDF over a slow connection or proxy can take a while
    const pdfLike = ctx.repos.items.getSummaryRow(itemId)?.content_source === 'pdf' || /\.pdf($|[?#])|\/pdf\//i.test(url);
    const resource = await fetchResource(url, pdfLike ? { timeoutMs: 120_000, ...fetchOptions } : fetchOptions);
    if (resource.kind === 'pdf' && resource.bytes) {
      const pdf = await extractPdf(resource.bytes);
      capture.applyExtractedText(itemId, {
        text: pdf.text,
        source: 'pdf',
        title: pdf.title,
        meta: pdf.author ? { authors: [pdf.author] } : undefined,
      });
      return;
    }
    if (resource.kind === 'html' && resource.text !== undefined) {
      const page = extractHtml(resource.text, ctx.config.maxTextChars);
      capture.applyExtractedText(itemId, {
        text: page.text,
        format: page.format,
        source: 'server_fetch',
        title: page.title,
        lang: page.lang,
        meta: { ...page.meta, ...(page.siteName ? { siteName: page.siteName } : {}) },
      });
      return;
    }
    throw new PermanentJobError(`无法读取这种内容（${resource.contentType || '未知类型'}）`);
  }

  /** Swaps a paper's abstract-only text for its PDF's full text; the title and metadata stay. */
  async function fullText(itemId: number, url: string): Promise<void> {
    const row = ctx.repos.items.getSummaryRow(itemId);
    if (!row || row.content_source === 'pdf') return; // the extension uploaded it meanwhile
    // a whole paper over a slow connection or proxy can take a while
    const resource = await fetchResource(url, { timeoutMs: 120_000, ...fetchOptions });
    if (resource.kind !== 'pdf' || !resource.bytes) return; // paywalls answer with a login page
    const pdf = await extractPdf(resource.bytes);
    if (wordCount(pdf.text) <= row.word_count * 1.5) return;
    capture.applyExtractedText(itemId, { text: pdf.text, source: 'pdf' });
  }

  return {
    type: 'extract',
    lane: 'extract',
    async run({ job, payload }) {
      const itemId = job.item_id;
      if (itemId === null) return;
      if (payload.mode === 'pdf_fulltext') {
        if (typeof payload.url === 'string') await fullText(itemId, payload.url);
        return;
      }
      const row = ctx.repos.items.getSummaryRow(itemId);
      if (!row) return;
      if (row.extract_state === 'done' && row.text_hash) return; // e.g. the extension uploaded the PDF meanwhile
      ctx.repos.items.update(itemId, { extract_state: 'running' });
      capture.emitItems([itemId]);
      try {
        await download(itemId, row.url);
      } catch (error) {
        if (!(error instanceof PermanentJobError)) {
          // will be retried: show it as waiting, not as running
          ctx.repos.items.update(itemId, { extract_state: 'pending', last_error: `暂时无法下载，稍后自动重试：${errorMessage(error)}` });
          capture.emitItems([itemId]);
        }
        throw error;
      }
    },
    onFailed(job, error) {
      const itemId = job.item_id;
      if (itemId === null || !ctx.repos.items.getSummaryRow(itemId)) return;
      const payload = parseJson<{ mode?: string; retries?: number }>(job.payload, {});
      // the item already has its landing page's text; the full text was a bonus
      if (payload.mode === 'pdf_fulltext') {
        ctx.logger.info(`没能下载论文全文（条目 #${itemId}）：${errorMessage(error)}`);
        return;
      }
      const retries = payload.retries ?? 0;
      const imported = ctx.repos.items.getSummaryRow(itemId)?.origin === 'import';
      const priority = imported ? LOW_PRIORITY : undefined;
      // old bookmarks are often dead: once is enough for them
      const later = !(error instanceof PermanentJobError) && !(imported && retries > 0) ? SLOW_RETRY_MS[retries] : undefined;
      if (later !== undefined) ctx.scheduler.schedule('extract', { itemId, payload: { ...payload, retries: retries + 1 }, delayMs: later, priority });
      const suffix = later !== undefined ? `（${laterText(later)}后自动再试）` : '';
      ctx.repos.items.update(itemId, { extract_state: 'failed', last_error: `抓取正文失败：${errorMessage(error)}${suffix}` });
      // still understand and index what we have (title, URL), so the item stays findable
      ctx.scheduler.schedule('enrich', { itemId, priority });
      ctx.scheduler.schedule('embed', { itemId, priority });
      capture.emitItems([itemId]);
    },
  };
}
