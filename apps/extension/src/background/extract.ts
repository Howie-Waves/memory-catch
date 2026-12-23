import type { CaptureContent, ItemMeta } from '@memory-catch/contract';
import { looksLikePdfUrl, tabUrl } from './tabs';

/** What the injected extractor returns (see src/content/extractor.ts). */
export type ExtractorResult =
  | { kind: 'pdf' }
  | {
      kind: 'html';
      title: string;
      text: string;
      format: 'plain' | 'markdown';
      byline?: string;
      excerpt?: string;
      lang?: string;
      siteName?: string;
      publishedTime?: string;
      meta: ItemMeta;
    };

export const EXTRACT_TIMEOUT_MS = 8_000;

function timeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function injectAndExtract(chromeApi: typeof chrome, tabId: number): Promise<ExtractorResult | undefined> {
  await chromeApi.scripting.executeScript({ target: { tabId }, files: ['content/extractor.js'] });
  const [first] = await chromeApi.scripting.executeScript({
    target: { tabId },
    func: () => (globalThis as unknown as { __memoryCatchExtract?: () => unknown }).__memoryCatchExtract?.(),
  });
  return first?.result as ExtractorResult | undefined;
}

/** HEAD request to find out whether a page the extractor could not read is a PDF. */
async function probePdf(url: string, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const res = await fetchImpl(url, { method: 'HEAD', credentials: 'include', signal: AbortSignal.timeout(4_000) });
    return (res.headers.get('content-type') ?? '').toLowerCase().includes('application/pdf');
  } catch {
    return false;
  }
}

/** Reads what the user is looking at in a tab. Never throws: failures become `unavailable` content. */
export async function extractTabContent(
  chromeApi: typeof chrome,
  tab: chrome.tabs.Tab,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = EXTRACT_TIMEOUT_MS,
): Promise<{ content: CaptureContent; title?: string }> {
  const url = tabUrl(tab);
  if (tab.discarded || tab.status === 'unloaded') return { content: { kind: 'unavailable', reason: 'discarded' } };
  if (looksLikePdfUrl(url)) return { content: { kind: 'pdf' } };
  // the first page has not arrived yet (slow site): nothing to read here, the server fetches it
  if (!tab.url && tab.pendingUrl) return { content: { kind: 'unavailable', reason: 'loading' } };
  try {
    const result = await timeout(injectAndExtract(chromeApi, tab.id!), timeoutMs);
    if (!result) throw new Error('extractor returned nothing');
    if (result.kind === 'pdf') return { content: { kind: 'pdf' } };
    return {
      title: result.title,
      content: {
        kind: 'html',
        text: result.text,
        format: result.format,
        title: result.title || undefined,
        byline: result.byline,
        excerpt: result.excerpt?.slice(0, 5000),
        lang: result.lang?.slice(0, 40),
        siteName: result.siteName?.slice(0, 300),
        publishedTime: result.publishedTime?.slice(0, 100),
        meta: result.meta,
      },
    };
  } catch (error) {
    if (await probePdf(url, fetchImpl)) return { content: { kind: 'pdf' } };
    const message = error instanceof Error ? error.message : String(error);
    return { content: { kind: 'unavailable', reason: message === 'timeout' ? 'timeout' : 'error', message: message.slice(0, 500) } };
  }
}
