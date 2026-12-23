import { Readability } from '@mozilla/readability';
import type { ItemMeta } from '@memory-catch/contract';
import { resolveLang } from './lang';
import { readMeta } from './meta';
import { htmlToMarkdown } from './text';

export interface ExtractedArticle {
  title: string;
  /** Light Markdown: see htmlToMarkdown. */
  text: string;
  format: 'markdown';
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
  /**
   * Tells which elements the page does not render. Defaults to the browser's own answer on a live page;
   * without one (server-side parsing) nothing is treated as hidden.
   */
  isHidden?: (el: Element) => boolean;
}

/**
 * On a live page in a real browser: is the element display:none? Deliberately not checkVisibility():
 * that also says "invisible" for display:contents wrappers (MDN's <main> is one) whose children show.
 */
function liveHiddenCheck(doc: Document): ((el: Element) => boolean) | null {
  const view = doc.defaultView;
  // checkVisibility only exists in real browsers; server-side DOMs (linkedom) cannot compute styles
  if (!view?.getComputedStyle || typeof (doc.documentElement as Element & { checkVisibility?: unknown } | null)?.checkVisibility !== 'function') return null;
  return (el) => view.getComputedStyle(el).display === 'none';
}

/**
 * Readability drops elements whose class or id sounds like page chrome (sidebar, header, menu…) and
 * exempts <body> but not <html> — so <html class="sidebar-visible"> (every mdBook site) throws the
 * whole page away. The root's own attributes never describe content.
 */
function neutralRoot(doc: Document): void {
  for (const name of ['class', 'id', 'role']) doc.documentElement?.removeAttribute(name);
}

/**
 * Removes from `copy` what the live page does not show — help dialogs, menus, inactive tabs —
 * so it cannot pass for the article. Collapsed sections (<details>, hidden="until-found") stay:
 * they are real content the reader can expand.
 */
function pruneUnrendered(live: Document, copy: Document, isHidden: (el: Element) => boolean): void {
  if (!live.body || !copy.body) return;
  const liveEls = live.body.querySelectorAll('*');
  const copyEls = copy.body.querySelectorAll('*');
  if (liveEls.length !== copyEls.length || liveEls.length > 80_000) return;
  for (let i = 0; i < liveEls.length; i++) {
    const target = copyEls[i]!;
    if (!target.isConnected) continue; // an ancestor is already gone
    const el = liveEls[i]!;
    if (el.closest('details:not([open]), [hidden="until-found"]')) continue;
    if (isHidden(el)) target.remove();
  }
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

  const visible = doc.cloneNode(true) as Document;
  const isHidden = opts.isHidden ?? liveHiddenCheck(doc);
  if (isHidden) pruneUnrendered(doc, visible, isHidden);
  neutralRoot(visible);

  let article: ReturnType<Readability['parse']>;
  try {
    // Readability rearranges the document it reads, so it gets its own copy; class names tell the language of code
    article = new Readability(visible.cloneNode(true) as Document, { charThreshold: minChars, keepClasses: true }).parse();
  } catch {
    article = null;
  }

  let text = article?.content ? htmlToMarkdown(inertContainer(doc, article.content)) : '';
  if (text.length < minChars && visible.body) {
    const fallback = htmlToMarkdown(visible.body);
    if (fallback.length > text.length) text = fallback;
  }

  const result: ExtractedArticle = {
    title: (article?.title || metaTitle || doc.title || '').trim(),
    text: text.slice(0, maxChars),
    format: 'markdown',
    byline: article?.byline?.trim() || undefined,
    excerpt: article?.excerpt?.trim() || meta.description,
    lang: resolveLang(text, article?.lang?.trim() || metaLang),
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
