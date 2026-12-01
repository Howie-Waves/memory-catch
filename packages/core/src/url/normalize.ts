/** Query params that only track where a click came from. Removed for de-duplication only. */
const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'yclid',
  'twclid',
  'ttclid',
  'li_fat_id',
  'mc_cid',
  'mc_eid',
  'igshid',
  'igsh',
  '_hsenc',
  '_hsmi',
  'hsctatracking',
  'spm',
  'scm',
  'vd_source',
  'share_source',
  'share_medium',
  'share_plat',
  'share_session_id',
  'share_tag',
  'share_from',
  'si',
  'ref',
  'ref_src',
  'ref_url',
  's_cid',
  '_ga',
  '_gl',
  '__twitter_impression',
]);

function isTrackingParam(name: string): boolean {
  const n = name.toLowerCase();
  return n.startsWith('utm_') || TRACKING_PARAMS.has(n);
}

const ARXIV_PATH = /^\/(?:abs|pdf|html)\/(.+?)(?:v\d+)?(?:\.pdf)?\/?$/i;

function specialKey(host: string, url: URL): string | null {
  if (host === 'arxiv.org' || host === 'export.arxiv.org') {
    const m = ARXIV_PATH.exec(url.pathname);
    if (m?.[1]) return `arxiv:${m[1]}`;
  }
  if (host === 'openreview.net' && (url.pathname === '/forum' || url.pathname === '/pdf')) {
    const id = url.searchParams.get('id');
    if (id) return `openreview:${id}`;
  }
  return null;
}

export interface NormalizedUrl {
  /** Stable key used to de-duplicate captures of the same page. */
  urlKey: string;
  /** Host without `www.`. */
  domain: string;
}

/**
 * Normalizes a URL into a de-duplication key: scheme-insensitive, without `www.`,
 * default ports, trailing slashes, tracking params and in-page anchors; remaining
 * params are sorted. Papers on arXiv / OpenReview collapse to one key per paper.
 */
export function normalizeUrl(raw: string): NormalizedUrl {
  const trimmed = raw.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { urlKey: trimmed, domain: '' };
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const special = specialKey(host, url);
  if (special) return { urlKey: special, domain: host };

  const params = [...url.searchParams.entries()]
    .filter(([name]) => !isTrackingParam(name))
    .sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  const search = params.length ? `?${new URLSearchParams(params).toString()}` : '';
  let path = url.pathname;
  if (path.length > 1) path = path.replace(/\/+$/, '') || '/';
  const hash = url.hash.startsWith('#/') || url.hash.startsWith('#!') ? url.hash : '';
  const port = url.port ? `:${url.port}` : '';
  const scheme = url.protocol === 'http:' || url.protocol === 'https:' ? 'https:' : url.protocol;
  return { urlKey: `${scheme}//${host}${port}${path}${search}${hash}`, domain: host };
}

/** Only web pages can be captured; browser-internal pages, files and data URLs cannot. */
export function isCapturableUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function domainOf(raw: string): string {
  return normalizeUrl(raw).domain;
}
