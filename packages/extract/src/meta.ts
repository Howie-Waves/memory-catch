import type { ItemMeta } from '@memory-catch/contract';

export interface PageMeta extends ItemMeta {
  title?: string;
  lang?: string;
}

function content(doc: Document, selectors: string[]): string | undefined {
  for (const selector of selectors) {
    const value = doc.querySelector(selector)?.getAttribute('content')?.trim();
    if (value) return value;
  }
  return undefined;
}

function contents(doc: Document, selector: string): string[] {
  return [...doc.querySelectorAll(selector)]
    .map((el) => el.getAttribute('content')?.trim() ?? '')
    .filter(Boolean);
}

const name = (n: string) => `meta[name="${n}"]`;
const prop = (p: string) => `meta[property="${p}"]`;

/** Reads OpenGraph, Twitter, Highwire/Google-Scholar (citation_*) and basic HTML metadata. */
export function readMeta(doc: Document): PageMeta {
  const authors = contents(doc, name('citation_author'));
  const author = content(doc, [name('author'), prop('article:author')]);
  const keywords = content(doc, [name('keywords'), name('citation_keywords')])
    ?.split(/[,;，；]/)
    .map((k) => k.trim())
    .filter(Boolean)
    .slice(0, 30);
  let doi = content(doc, [name('citation_doi'), name('dc.identifier'), name('DC.identifier')]);
  if (doi && !/^10\.\d{4,9}\//.test(doi.replace(/^doi:/i, ''))) doi = undefined;
  const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim();

  const meta: PageMeta = {
    title: content(doc, [prop('og:title'), name('twitter:title'), name('citation_title')]) ?? (doc.title?.trim() || undefined),
    description: content(doc, [name('description'), prop('og:description'), name('twitter:description'), name('citation_abstract')]),
    siteName: content(doc, [prop('og:site_name'), name('application-name')]),
    publishedAt: content(doc, [
      prop('article:published_time'),
      name('citation_publication_date'),
      name('citation_date'),
      name('citation_online_date'),
      name('date'),
    ]),
    authors: authors.length ? authors.slice(0, 50) : author ? [author] : undefined,
    doi: doi?.replace(/^doi:/i, ''),
    pdfUrl: content(doc, [name('citation_pdf_url')]),
    journal: content(doc, [name('citation_journal_title'), name('citation_conference_title')]),
    arxivId: content(doc, [name('citation_arxiv_id')]),
    canonicalUrl: canonical || undefined,
    keywords: keywords?.length ? keywords : undefined,
    lang: doc.documentElement?.getAttribute('lang')?.trim() || undefined,
  };
  for (const key of Object.keys(meta) as (keyof PageMeta)[]) {
    if (meta[key] === undefined) delete meta[key];
  }
  return meta;
}
