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

/** Site boilerplate in front of the real title. */
const TITLE_PREFIXES = [
  /^GitHub - (?=[\w.-]+\/[\w.-]+)/, // "GitHub - owner/repo: description"
  /^Paper page - /i, // Hugging Face papers
  /^\[\d{4}\.\d{4,5}(?:v\d+)?\]\s+/, // arXiv "[2502.11089] Title" (the id is kept in the metadata)
];
/** Trailing parts that name a site or its section rather than the page. */
const SITE_SUFFIX =
  /^(?:wikipedia|维基百科.*|百度百科|知乎|掘金|简书|博客园|csdn博客|medium|youtube|哔哩哔哩.*|bilibili|.+\bdocumentation|.+\bdocs|.+文档|.+网络日志|.+的博客|.+'s blog)$/i;
/** Chinese sites often glue their name on without spaces: "标题-CSDN博客". */
const GLUED_SUFFIX = /\s*[-_|—]\s*(?:CSDN博客|博客园|简书|掘金|知乎)$/i;

/** Strips site boilerplate ("GitHub - ", "[2502.11089] ", "| MDN", " - Wikipedia") from page titles. */
export function cleanTitle(title: string, siteName?: string): string {
  const original = title.replace(/\s+/g, ' ').trim();
  let t = original;
  for (const prefix of TITLE_PREFIXES) t = t.replace(prefix, '');
  t = t.replace(GLUED_SUFFIX, '');
  const site = siteName?.replace(/\s+/g, ' ').trim().toLowerCase();
  if (site) {
    const escaped = site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`\\s*[|\\-–—·]\\s*${escaped}\\s*$`, 'i'), '');
  }
  // one trailing " | X" / " - X" / " — X" part that names the site
  const separators = [...t.matchAll(/\s+[|\-–—·]\s+/g)];
  const last = separators.at(-1);
  if (last?.index !== undefined) {
    const head = t.slice(0, last.index).trim();
    const tail = t.slice(last.index + last[0].length).trim();
    const lower = tail.toLowerCase();
    const namesSite = Boolean(site) && lower.length >= 3 && (site === lower || site!.startsWith(`${lower} `) || lower.startsWith(`${site} `) || lower.startsWith(site!));
    if (head.length >= 4 && tail.length <= 60 && (namesSite || SITE_SUFFIX.test(tail))) t = head;
  }
  t = t.trim();
  return t.length >= 2 ? t : original;
}

/**
 * True when a title is only a stand-in — the URL, the bare host (what a loading tab shows), a file
 * name or an arXiv id — so a real title may replace it and there is nothing to understand from it.
 */
export function isPlaceholderTitle(title: string, url: string): boolean {
  const t = title.trim();
  if (!t || t === url || t === titleFromUrl(url)) return true;
  if (/\.pdf$/i.test(t)) return true;
  if (/^\d{4}\.\d{4,5}(v\d+)?$/.test(t)) return true;
  try {
    const parsed = new URL(url);
    if (t === parsed.host || t === parsed.hostname || t === parsed.hostname.replace(/^www\./, '') || t === `${parsed.host}${parsed.pathname}`) return true;
    const last = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).at(-1) ?? '');
    return t === last;
  } catch {
    return false;
  }
}

/**
 * A readable stand-in title for a page we could not read yet: the last path segment when it reads like
 * words ("Transformer (deep learning architecture)"), else host and path. Recognised as a placeholder,
 * so the real title replaces it once the page is fetched.
 */
export function titleFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = decodeURIComponent(segments.at(-1) ?? '')
      .replace(/\.(html?|php|aspx?)$/i, '')
      .replace(/[_+]+/g, ' ')
      .trim();
    const wordy = (last.match(/[\p{L}]/gu) ?? []).length >= 4 && !/^\d{4}\.\d{4,5}(v\d+)?$/.test(last);
    if (wordy && /\s|[\p{Script=Han}]/u.test(last)) return last;
    const path = decodeURIComponent(parsed.pathname).replace(/\/$/, '');
    return `${parsed.hostname.replace(/^www\./, '')}${path}`;
  } catch {
    return url;
  }
}
