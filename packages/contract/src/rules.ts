/**
 * URL rules shared by the extension and the server (zod-free, so the extension can import it cheaply):
 * which pages are never remembered automatically or mirrored from the browser history.
 */

/** Sites never remembered automatically nor mirrored from history unless the user changes the list. */
export const DEFAULT_EXCLUDED_DOMAINS = [
  'mail.google.com',
  'outlook.live.com',
  'outlook.office.com',
  'mail.qq.com',
  'mail.163.com',
  'accounts.google.com',
  'login.microsoftonline.com',
  'pay.weixin.qq.com',
  'alipay.com',
  'paypal.com',
];

/** Search result pages are queries, not pages worth remembering. */
const SEARCH_PAGES: { host: RegExp; path: RegExp; param?: string }[] = [
  { host: /(^|\.)google\.[a-z.]+$/, path: /^\/(search|webhp)/ },
  { host: /(^|\.)bing\.com$/, path: /^\/search/ },
  { host: /(^|\.)baidu\.com$/, path: /^\/(s|baidu)$/ },
  { host: /(^|\.)duckduckgo\.com$/, path: /^\/$/, param: 'q' },
  { host: /(^|\.)sogou\.com$/, path: /^\/(web|sogou)/ },
  { host: /^(www\.)?so\.com$/, path: /^\/s/ },
  { host: /(^|\.)yandex\.[a-z.]+$/, path: /^\/search/ },
  { host: /(^|\.)search\.yahoo\.com$/, path: /^\/search/ },
];

export function isSearchResultsPage(url: URL): boolean {
  return SEARCH_PAGES.some((rule) => rule.host.test(url.hostname) && rule.path.test(url.pathname) && (!rule.param || url.searchParams.has(rule.param)));
}

/** Normalises what a user types into the exclusion list: "https://Mail.Google.com/x" → "mail.google.com", "www.bank.com" → "bank.com". */
export function normalizeDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/^\*?\./, '')
    .replace(/^www\./, '')
    .replace(/:\d+$/, '');
}

const LOCAL_HOSTS = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)$|\.local$|\.localhost$/;

/**
 * True for pages that are never remembered automatically nor mirrored from history: non-web pages,
 * local servers (dev servers, Memory-Catch itself), search result pages and excluded sites.
 * Catching a page on purpose is never blocked by this.
 */
export function isAutoExcluded(rawUrl: string, excludedDomains: readonly string[]): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return true;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
  const host = url.hostname.toLowerCase();
  if (LOCAL_HOSTS.test(host)) return true;
  if (isSearchResultsPage(url)) return true;
  return excludedDomains.some((domain) => {
    const d = normalizeDomain(domain);
    return Boolean(d) && (host === d || host.endsWith(`.${d}`));
  });
}
