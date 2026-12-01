import type { ExtractorResult } from '../background/extract';

export interface MockTab {
  id: number;
  windowId: number;
  url: string;
  /** Where a tab whose first page has not arrived yet is going (its `url` is still empty). */
  pendingUrl?: string;
  status?: 'loading' | 'complete' | 'unloaded';
  title?: string;
  active?: boolean;
  pinned?: boolean;
  audible?: boolean;
  discarded?: boolean;
  lastAccessed?: number;
  groupId?: number;
  favIconUrl?: string;
}

export type ExtractBehaviour = ExtractorResult | Error | 'hang';

/** In-memory stand-in for the subset of the chrome.* API the extension uses. */
export function createChromeMock(opts: { tabs: MockTab[]; extract?: (tabId: number) => ExtractBehaviour; groups?: Record<number, string> }) {
  let tabs: MockTab[] = opts.tabs.map((t) => ({ active: false, pinned: false, groupId: -1, ...t }));
  let nextId = 1000;
  const store = new Map<string, unknown>();
  const created: { windowId?: number; url: string; active?: boolean }[] = [];
  const grouped: { tabIds: number[]; title?: string }[] = [];

  const storageArea = {
    async get(keys: string | string[] | null) {
      if (keys === null) return Object.fromEntries(store);
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => store.has(k)).map((k) => [k, structuredClone(store.get(k))]));
    },
    async set(items: Record<string, unknown>) {
      for (const [k, v] of Object.entries(items)) store.set(k, structuredClone(v));
    },
    async remove(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
    },
  };

  const chromeMock = {
    runtime: { id: 'ext-id', getManifest: () => ({ version: '0.1.0' }) },
    storage: { local: storageArea },
    tabs: {
      async query(q: { windowId?: number; active?: boolean; lastFocusedWindow?: boolean; currentWindow?: boolean }) {
        return tabs.filter(
          (t) =>
            (q.windowId === undefined || t.windowId === q.windowId) &&
            (!q.lastFocusedWindow && !q.currentWindow ? true : t.windowId === 1) &&
            (q.active === undefined || Boolean(t.active) === q.active),
        );
      },
      async get(id: number) {
        const tab = tabs.find((t) => t.id === id);
        if (!tab) throw new Error(`No tab with id: ${id}`);
        return tab;
      },
      async remove(ids: number | number[]) {
        const list = Array.isArray(ids) ? ids : [ids];
        const missing = list.filter((id) => !tabs.some((t) => t.id === id));
        if (missing.length) throw new Error(`No tab with id: ${missing[0]}`);
        tabs = tabs.filter((t) => !list.includes(t.id));
      },
      async create(props: { windowId?: number; url: string; active?: boolean }) {
        created.push(props);
        const tab: MockTab = { id: nextId++, windowId: props.windowId ?? 1, url: props.url, active: props.active, groupId: -1 };
        tabs.push(tab);
        return tab;
      },
      async group({ tabIds }: { tabIds: number[] }) {
        grouped.push({ tabIds });
        return 77;
      },
    },
    tabGroups: {
      async get(id: number) {
        if (!(opts.groups ?? {})[id]) throw new Error('no group');
        return { id, title: opts.groups![id] };
      },
      async update(_id: number, props: { title?: string }) {
        grouped.at(-1)!.title = props.title;
        return {};
      },
    },
    windows: {
      async create(props: { url: string }) {
        const tab: MockTab = { id: nextId++, windowId: 9, url: props.url, groupId: -1 };
        tabs.push(tab);
        created.push({ windowId: 9, url: props.url });
        return { id: 9, tabs: [tab] };
      },
      async getCurrent() {
        return { id: 1 };
      },
    },
    scripting: {
      async executeScript(details: { target: { tabId: number }; files?: string[]; func?: () => unknown }) {
        if (details.files) return [{}];
        const behaviour = opts.extract?.(details.target.tabId) ?? { kind: 'html', title: 'T', text: `content of ${details.target.tabId}`, meta: {} };
        if (behaviour === 'hang') return new Promise(() => undefined);
        if (behaviour instanceof Error) throw behaviour;
        return [{ result: behaviour }];
      },
    },
  };

  return {
    chrome: chromeMock as unknown as typeof chrome,
    storage: storageArea as unknown as chrome.storage.StorageArea,
    store,
    created,
    grouped,
    openTabs: () => tabs as unknown as chrome.tabs.Tab[],
  };
}
