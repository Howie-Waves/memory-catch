import type { BridgeMethod, CatchTabsResult, PageWatchState } from '@memory-catch/contract';

export type CatchScope = 'tab' | 'window' | 'idle';

/** Messages sent to the background service worker by the extension's own pages and content scripts. */
export type ExtensionMessage =
  | { kind: 'bridge'; method: BridgeMethod; params: unknown; windowId?: number }
  | { kind: 'panel.status' }
  | { kind: 'popup.catch'; scope: CatchScope; close: boolean; note?: string; windowId?: number }
  | { kind: 'popup.status'; windowId?: number }
  | { kind: 'popup.flush' }
  | { kind: 'popup.reopen'; sessionId: number; windowId?: number }
  | { kind: 'popup.find'; q: string }
  | { kind: 'popup.open'; url: string; itemId: number | null; windowId?: number }
  /** The saved copy of the page in front of the user, when there is one. */
  | { kind: 'popup.known'; url: string; title: string }
  /** Stops recording until then; null = go on. */
  | { kind: 'popup.pause'; until: string | null }
  /** Never (or again) remember pages of this site on its own. */
  | { kind: 'popup.exclude'; host: string; exclude: boolean };

export type BridgeReply = { ok: true; result: unknown } | { ok: false; error: { code: string; message: string } };
export type Reply<T> = ({ ok: true } & T) | { ok: false; error: string };

export interface PanelStatus {
  server: 'online' | 'offline' | 'waiting';
  serverUrl: string;
}

export interface PopupStatus extends PanelStatus {
  windowTabs: number;
  idleTabs: number;
  idleHours: number;
  closeAfterCatch: boolean;
  pendingSync: number;
  llmConfigured: boolean | null;
  /** Pages remembered on their own today. */
  rememberedToday: number;
  recording: 'on' | 'paused' | 'off';
  pausedUntil: string | null;
  page: PopupPage | null;
}

/** The page in front of the user. */
export interface PopupPage {
  title: string;
  url: string;
  host: string;
  favIconUrl?: string;
  state: PageWatchState;
  secondsLeft: number | null;
}

/** A saved page, or (without `itemId`) one that was only visited. */
export interface FoundPage {
  itemId: number | null;
  url: string;
  title: string;
  domain: string;
  at: string;
}

export type FindReply = Reply<{ pages: FoundPage[]; terms: string[] }>;
export type KnownReply = Reply<{ item: { id: number; at: string } | null }>;
export type CatchReply = Reply<{ outcome: CatchTabsResult }>;
