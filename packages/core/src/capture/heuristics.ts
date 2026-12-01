import type { ItemKind, ItemMeta } from '@memory-catch/contract';

const PAPER_DOMAINS = [
  'arxiv.org',
  'openreview.net',
  'aclanthology.org',
  'semanticscholar.org',
  'dl.acm.org',
  'ieeexplore.ieee.org',
  'link.springer.com',
  'sciencedirect.com',
  'nature.com',
  'science.org',
  'biorxiv.org',
  'medrxiv.org',
  'papers.nips.cc',
  'proceedings.neurips.cc',
  'proceedings.mlr.press',
  'cnki.net',
  'researchgate.net',
];
const REPO_DOMAINS = ['github.com', 'gitlab.com', 'gitee.com', 'bitbucket.org', 'codeberg.org'];
const VIDEO_DOMAINS = ['youtube.com', 'youtu.be', 'bilibili.com', 'vimeo.com'];
const DISCUSSION_DOMAINS = ['stackoverflow.com', 'stackexchange.com', 'reddit.com', 'news.ycombinator.com', 'v2ex.com', 'lobste.rs'];
const DOCS_DOMAINS = [
  'developer.mozilla.org',
  'learn.microsoft.com',
  'docs.rs',
  'doc.rust-lang.org',
  'pkg.go.dev',
  'readthedocs.io',
  'readthedocs.org',
  'docs.python.org',
];
const ARTICLE_DOMAINS = [
  'medium.com',
  'dev.to',
  'substack.com',
  'juejin.cn',
  'zhuanlan.zhihu.com',
  'mp.weixin.qq.com',
  'cnblogs.com',
  'sspai.com',
  'hashnode.dev',
];

function matches(domain: string, list: string[]): boolean {
  return list.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/**
 * Cheap kind guess from URL and metadata, so filters work before (or without)
 * model enrichment. Returns null when unsure; enrichment decides later.
 */
export function guessKind(url: string, domain: string, meta?: ItemMeta): ItemKind | null {
  let path = '';
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    // ignore
  }
  if (meta?.doi || meta?.arxivId || meta?.journal) return 'paper';
  if (matches(domain, PAPER_DOMAINS)) return 'paper';
  if (domain === 'huggingface.co' && path.startsWith('/papers/')) return 'paper';
  if (matches(domain, REPO_DOMAINS)) {
    if (/\/(issues|pull|discussions)\//.test(path)) return 'discussion';
    if (path.split('/').filter(Boolean).length >= 2) return 'repo';
    return null;
  }
  if (domain === 'huggingface.co' && path.split('/').filter(Boolean).length >= 2) return 'repo';
  if (matches(domain, VIDEO_DOMAINS)) return 'video';
  if (matches(domain, DISCUSSION_DOMAINS)) return 'discussion';
  if ((domain === 'zhihu.com' || domain.endsWith('.zhihu.com')) && path.startsWith('/question')) return 'discussion';
  if (matches(domain, ARTICLE_DOMAINS)) return 'article';
  if (matches(domain, DOCS_DOMAINS)) return 'docs';
  if (/^(docs|doc|developer|developers|devdocs|api)\./.test(domain)) return 'docs';
  if (/\/(docs|documentation|reference|api-reference|manual)(\/|$)/.test(path)) return 'docs';
  return null;
}

/** Strips "| Site" / " - Site" suffixes that add noise to titles. */
export function cleanTitle(title: string, siteName?: string): string {
  let t = title.replace(/\s+/g, ' ').trim();
  if (siteName) {
    const escaped = siteName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`\\s*[|\\-–—·]\\s*${escaped}\\s*$`, 'i'), '').trim();
  }
  return t;
}
