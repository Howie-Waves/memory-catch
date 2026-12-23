import { splitTerms, type ApiClient } from '@memory-catch/client';
import type { FoundPage } from '../shared/messages';
import { t } from '../shared/i18n';
import { isWebUrl, openOrFocus } from './tabs';

type Disposition = 'currentTab' | 'newForegroundTab' | 'newBackgroundTab';

export interface FinderDeps {
  chrome: typeof chrome;
  serverUrl: () => Promise<string>;
  apiFor: (serverUrl: string) => Pick<ApiClient, 'search' | 'markOpened'>;
}

/** The address bar understands a little markup; everything else has to be escaped. */
export const escapeMarkup = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!).replace(/[\u0000-\u001f\u007f\ufffe\uffff]/g, ' ');

/** `text` with the words that were searched for in <match>. */
export const withMatches = (text: string, terms: string[]): string =>
  splitTerms(text, terms)
    .map((part) => (part.hit ? `<match>${escapeMarkup(part.text)}</match>` : escapeMarkup(part.text)))
    .join('');

/** Finds saved and visited pages from the popup and from the address bar ("mc", space, what you remember). */
export class Finder {
  private latest = 0;

  constructor(private readonly deps: FinderDeps) {}

  /** Saved pages first, then pages that were only visited. */
  async find(q: string, limit: number): Promise<{ pages: FoundPage[]; terms: string[] }> {
    const { hits, history, terms } = await this.deps.apiFor(await this.deps.serverUrl()).search({ q, limit });
    const pages: FoundPage[] = [
      ...hits.map(({ item }) => ({ itemId: item.id, url: item.url, title: item.title, domain: item.domain, at: item.lastCapturedAt })),
      ...history.filter((entry) => entry.itemId === null).map((entry) => ({ itemId: null, url: entry.url, title: entry.title || entry.url, domain: entry.domain, at: entry.lastVisitAt })),
    ];
    return { pages: pages.filter((page) => isWebUrl(page.url)).slice(0, limit), terms };
  }

  /** Shows a page that was found, in its own tab when it is still open somewhere. */
  async open(page: Pick<FoundPage, 'url' | 'itemId'>, opts: { windowId?: number; active?: boolean } = {}): Promise<void> {
    if (!isWebUrl(page.url)) return;
    await openOrFocus(this.deps.chrome, page.url, opts);
    if (page.itemId !== null) await this.deps.apiFor(await this.deps.serverUrl()).markOpened(page.itemId).catch(() => undefined);
  }

  /** Suggestions while typing in the address bar; null when something newer has been typed meanwhile. */
  async suggest(text: string): Promise<chrome.omnibox.SuggestResult[] | null> {
    const q = text.trim();
    const mine = ++this.latest;
    await this.deps.chrome.omnibox.setDefaultSuggestion({ description: q ? t.omniboxFind(`<match>${escapeMarkup(q)}</match>`) : t.omniboxHint });
    if (!q) return [];
    await new Promise((resolve) => setTimeout(resolve, 120)); // fast typists
    if (mine !== this.latest) return null;
    const { pages, terms } = await this.find(q, 8).catch(() => ({ pages: [], terms: [] }));
    if (mine !== this.latest) return null;
    return pages.map((page) => ({
      content: page.url,
      description: `${withMatches(page.title, terms)} <dim>– ${escapeMarkup(page.domain)}${page.itemId === null ? ` · ${escapeMarkup(t.onlyVisited)}` : ''}</dim>`,
    }));
  }

  /** Enter in the address bar: a suggestion is a link, anything else is a search. */
  async enter(text: string, disposition: Disposition): Promise<void> {
    const { tabs } = this.deps.chrome;
    const input = text.trim();
    const isLink = isWebUrl(input) && !/\s/.test(input);
    const url = isLink ? input : `${await this.deps.serverUrl()}/search?q=${encodeURIComponent(input)}`;
    if (disposition === 'currentTab') await tabs.update({ url });
    else await tabs.create({ url, active: disposition === 'newForegroundTab' });
  }
}
