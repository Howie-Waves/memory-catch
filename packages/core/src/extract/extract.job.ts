import type { CoreContext } from '../context';
import { PermanentJobError, type JobHandler } from '../jobs/types';
import type { CaptureService } from '../services/capture.service';
import { errorMessage } from '../util/errors';
import { fetchResource, type FetchOptions } from './fetcher';
import { extractHtml } from './html';
import { extractPdf } from './pdf';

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
    const resource = await fetchResource(url, fetchOptions);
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
        source: 'server_fetch',
        title: page.title,
        lang: page.lang,
        meta: { ...page.meta, ...(page.siteName ? { siteName: page.siteName } : {}) },
      });
      return;
    }
    throw new PermanentJobError(`无法读取这种内容（${resource.contentType || '未知类型'}）`);
  }

  return {
    type: 'extract',
    lane: 'extract',
    async run({ job }) {
      const itemId = job.item_id;
      if (itemId === null) return;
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
      ctx.repos.items.update(itemId, { extract_state: 'failed', last_error: `抓取正文失败：${errorMessage(error)}` });
      // still understand and index what we have (title, URL), so the item stays findable
      ctx.scheduler.schedule('enrich', { itemId });
      ctx.scheduler.schedule('embed', { itemId });
      capture.emitItems([itemId]);
    },
  };
}
