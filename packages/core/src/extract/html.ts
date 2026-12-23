import { extractArticle, type ExtractedArticle } from '@memory-catch/extract';
import { parseHTML } from 'linkedom';

/** Readability extraction for HTML downloaded by the server. */
export function extractHtml(html: string, maxChars = 500_000): ExtractedArticle {
  const { document } = parseHTML(html);
  if (!document.documentElement) return { title: '', text: '', format: 'markdown', meta: {} };
  return extractArticle(document as unknown as Document, { maxChars });
}
