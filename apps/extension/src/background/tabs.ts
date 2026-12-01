import type { OpenTab } from '@memory-catch/contract';
import { originOf } from '../shared/settings';

/** The tab's address — for a tab whose first page is still loading, where it is going (pendingUrl). */
export function tabUrl(tab: chrome.tabs.Tab): string {
  return tab.url || tab.pendingUrl || '';
}

export function isWebUrl(url: string | undefined): url is string {
  if (!url) return false;
  return url.startsWith('http://') || url.startsWith('https://');
}

export function isSelfUrl(url: string, serverUrl: string): boolean {
  return originOf(url) === originOf(serverUrl);
}

/** Tabs worth offering for capture: web pages that are not Memory-Catch itself. */
export function isCapturableTab(tab: chrome.tabs.Tab, serverUrl: string): boolean {
  const url = tabUrl(tab);
  return isWebUrl(url) && !isSelfUrl(url, serverUrl);
}

/** Idle = not visited for `hours`, and not active, pinned or playing audio. */
export function isIdleTab(tab: chrome.tabs.Tab, now: number, hours: number): boolean {
  if (tab.active || tab.pinned || tab.audible) return false;
  if (!tab.lastAccessed) return false;
  return now - tab.lastAccessed >= hours * 3_600_000;
}

export function looksLikePdfUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return /\.pdf$/i.test(u.pathname) || (u.hostname.endsWith('arxiv.org') && u.pathname.startsWith('/pdf/'));
  } catch {
    return false;
  }
}

export async function groupTitleOf(chromeApi: typeof chrome, groupId: number | undefined): Promise<string | null> {
  if (groupId === undefined || groupId < 0 || !chromeApi.tabGroups) return null;
  try {
    return (await chromeApi.tabGroups.get(groupId)).title || null;
  } catch {
    return null;
  }
}

export async function toOpenTab(chromeApi: typeof chrome, tab: chrome.tabs.Tab): Promise<OpenTab> {
  return {
    tabId: tab.id!,
    windowId: tab.windowId,
    title: tab.title ?? '',
    url: tabUrl(tab),
    favIconUrl: tab.favIconUrl && tab.favIconUrl.length < 20_000 ? tab.favIconUrl : undefined,
    active: Boolean(tab.active),
    pinned: Boolean(tab.pinned),
    audible: Boolean(tab.audible),
    discarded: Boolean(tab.discarded),
    groupTitle: await groupTitleOf(chromeApi, tab.groupId),
    lastAccessed: tab.lastAccessed,
  };
}

/** Opens URLs, optionally in a new window and/or as a named tab group. */
export async function openUrls(
  chromeApi: typeof chrome,
  urls: string[],
  opts: { windowId?: number; newWindow?: boolean; groupTitle?: string },
): Promise<number> {
  const safe = urls.filter(isWebUrl);
  if (!safe.length) return 0;
  let windowId = opts.windowId;
  const tabIds: number[] = [];
  if (opts.newWindow) {
    const win = await chromeApi.windows.create({ url: safe[0], focused: true });
    windowId = win?.id;
    const first = win?.tabs?.[0]?.id;
    if (first !== undefined) tabIds.push(first);
    for (const url of safe.slice(1)) {
      const tab = await chromeApi.tabs.create({ windowId, url, active: false });
      if (tab.id !== undefined) tabIds.push(tab.id);
    }
  } else {
    for (const [i, url] of safe.entries()) {
      const tab = await chromeApi.tabs.create({ ...(windowId !== undefined ? { windowId } : {}), url, active: i === 0 });
      if (tab.id !== undefined) tabIds.push(tab.id);
    }
  }
  if (opts.groupTitle && tabIds.length > 1 && chromeApi.tabs.group) {
    try {
      const groupId = await (chromeApi.tabs.group({
        tabIds: tabIds as [number, ...number[]],
        ...(windowId !== undefined ? { createProperties: { windowId } } : {}),
      }) as Promise<number>);
      await chromeApi.tabGroups.update(groupId, { title: opts.groupTitle.slice(0, 60), collapsed: false });
    } catch {
      // grouping is cosmetic
    }
  }
  return tabIds.length;
}
