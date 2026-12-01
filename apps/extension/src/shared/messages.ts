import type { BridgeMethod, CatchTabsResult } from '@memory-catch/contract';

export type CatchScope = 'tab' | 'window' | 'idle';

/** Messages sent to the background service worker by the extension's own pages and content scripts. */
export type ExtensionMessage =
  | { kind: 'bridge'; method: BridgeMethod; params: unknown; windowId?: number }
  | { kind: 'popup.catch'; scope: CatchScope; close: boolean; note?: string; windowId?: number }
  | { kind: 'popup.status'; windowId?: number }
  | { kind: 'popup.flush' }
  | { kind: 'popup.reopen'; sessionId: number; windowId?: number };

export type BridgeReply = { ok: true; result: unknown } | { ok: false; error: { code: string; message: string } };

export interface PopupStatus {
  serverOnline: boolean;
  serverUrl: string;
  windowTabs: number;
  allTabs: number;
  idleTabs: number;
  idleHours: number;
  closeAfterCatch: boolean;
  pendingSync: number;
  llmConfigured: boolean | null;
}

export type CatchReply = { ok: true; outcome: CatchTabsResult } | { ok: false; error: string };
