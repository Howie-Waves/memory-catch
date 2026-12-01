import { Readability } from '@mozilla/readability';
import type { ItemMeta } from '@memory-catch/contract';
import { readMeta } from './meta';
import { htmlToText } from './text';

export interface ExtractedArticle {
  title: string;
  text: string;
  byline?: string;
  excerpt?: string;
  lang?: string;
  siteName?: string;
  publishedTime?: string;
  meta: ItemMeta;
}

export interface ExtractOptions {
  maxChars?: number;
  /** Below this many characters the readable article is considered a miss and body text is used. */
  minArticleChars?: number;
}

/** Parses HTML into a container that never loads images or runs scripts. */
function inertContainer(doc: Document, html: string): Element {
  const inertDoc = doc.implementation?.createHTMLDocument?.('') ?? doc;
  const container = inertDoc.createElement('div');
  container.innerHTML = html;
  return container;
}

/**
 * Extracts the main readable text and metadata of a page. Works on a live
 * browser document (extension) and on a linkedom document (server fetch).
 * The given document is never modified.
 */
export function extractArticle(doc: Document, opts: ExtractOptions = {}): ExtractedArticle {
  const maxChars = opts.maxChars ?? 500_000;
  const minChars = opts.minArticleChars ?? 200;
  const { title: metaTitle, lang: metaLang, ...meta } = readMeta(doc);

  let article: ReturnType<Readability['parse']> = null;
  try {
    const clone = doc.cloneNode(true) as Document;
    article = new Readability(clone, { charThreshold: minChars }).parse();
  } catch {
    article = null;
  }

  let text = article?.content ? htmlToText(inertContainer(doc, article.content)) : '';
  if (text.length < minChars && doc.body) {
    const fallback = htmlToText(doc.body);
    if (fallback.length > text.length) text = fallback;
  }

  const result: ExtractedArticle = {
    title: (article?.title || metaTitle || doc.title || '').trim(),
    text: text.slice(0, maxChars),
    byline: article?.byline?.trim() || undefined,
    excerpt: article?.excerpt?.trim() || meta.description,
    lang: article?.lang?.trim() || metaLang,
    siteName: article?.siteName?.trim() || meta.siteName,
    publishedTime: article?.publishedTime?.trim() || meta.publishedAt,
    meta,
  };
  for (const key of Object.keys(result) as (keyof ExtractedArticle)[]) {
    if (result[key] === undefined) delete result[key];
  }
  return result;
}

/** True when the browser is showing a PDF (Chrome's viewer keeps the PDF content type on the document). */
export function isPdfDocument(doc: Document): boolean {
  return doc.contentType === 'application/pdf';
}
