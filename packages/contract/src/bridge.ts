import { z } from 'zod';
import { OpenTab } from './chat';
import { SessionSource } from './common';

/**
 * Bridge protocol between the web UI (served by the local server) and the browser extension.
 *
 * Transport A (normal tab): window.postMessage <-> extension content script <-> chrome.runtime
 * Transport B (side panel):  iframe parent.postMessage <-> side panel host page (extension page)
 */
import { BRIDGE_EXT_SOURCE, BRIDGE_WEB_SOURCE } from './constants';
export { BRIDGE_EXT_SOURCE, BRIDGE_PROTOCOL_VERSION, BRIDGE_WEB_SOURCE } from './constants';

export const GetInfoParams = z.object({});
export const GetInfoResult = z.object({
  version: z.string(),
  protocol: z.number().int(),
  serverUrl: z.string(),
  queue: z.object({ pending: z.number().int() }),
});
export type GetInfoResult = z.infer<typeof GetInfoResult>;

export const GetOpenTabsParams = z.object({ scope: z.enum(['window', 'all']).default('window') });
export const GetOpenTabsResult = z.object({ windowId: z.number().int().nullable(), tabs: z.array(OpenTab) });
export type GetOpenTabsResult = z.infer<typeof GetOpenTabsResult>;

export const CatchTabsParams = z.object({
  tabIds: z.array(z.number().int()).min(1).max(500),
  close: z.boolean().default(true),
  source: SessionSource.default('selection'),
  sessionName: z.string().max(200).optional(),
});
export type CatchTabsParams = z.infer<typeof CatchTabsParams>;

export const CatchTabsResult = z.object({
  sessionId: z.number().int().nullable(),
  captured: z.number().int(),
  skipped: z.array(z.object({ title: z.string(), url: z.string(), reason: z.string() })),
  closed: z.number().int(),
  /** True when the server was unreachable and the capture waits in the extension's local queue. */
  queued: z.boolean(),
});
export type CatchTabsResult = z.infer<typeof CatchTabsResult>;

export const OpenUrlsParams = z.object({
  urls: z.array(z.string().max(8192)).min(1).max(100),
  newWindow: z.boolean().default(false),
  groupTitle: z.string().max(200).optional(),
});
export type OpenUrlsParams = z.infer<typeof OpenUrlsParams>;

export const OpenUrlsResult = z.object({ opened: z.number().int() });
export type OpenUrlsResult = z.infer<typeof OpenUrlsResult>;

/** What Memory-Catch is doing with the page in front of the user. */
export const PageWatchState = z.enum([
  /** Saved: closing the tab is safe. */
  'remembered',
  /** Being read; saved after `secondsLeft`. */
  'reading',
  /** On the "never record" list, a local address or a search page. */
  'excluded',
  /** Recording is paused or switched off. */
  'off',
  /** Not a web page (browser settings, a file …) or an incognito window. */
  'unsupported',
]);
export type PageWatchState = z.infer<typeof PageWatchState>;

export const GetActiveTabParams = z.object({});
export const GetActiveTabResult = z.object({ tab: OpenTab.nullable(), state: PageWatchState, secondsLeft: z.number().nullable() });
export type GetActiveTabResult = z.infer<typeof GetActiveTabResult>;

export const BridgeMethods = {
  getInfo: { params: GetInfoParams, result: GetInfoResult },
  getOpenTabs: { params: GetOpenTabsParams, result: GetOpenTabsResult },
  getActiveTab: { params: GetActiveTabParams, result: GetActiveTabResult },
  catchTabs: { params: CatchTabsParams, result: CatchTabsResult },
  openUrls: { params: OpenUrlsParams, result: OpenUrlsResult },
} as const;
export type BridgeMethod = keyof typeof BridgeMethods;
export const BRIDGE_METHODS = Object.keys(BridgeMethods) as BridgeMethod[];
export type BridgeParams<M extends BridgeMethod> = z.input<(typeof BridgeMethods)[M]['params']>;
export type BridgeResult<M extends BridgeMethod> = z.infer<(typeof BridgeMethods)[M]['result']>;

export const BridgeRequest = z.object({
  source: z.literal(BRIDGE_WEB_SOURCE),
  id: z.string().max(100),
  method: z.enum(['getInfo', 'getOpenTabs', 'getActiveTab', 'catchTabs', 'openUrls']),
  params: z.unknown(),
});
export type BridgeRequest = z.infer<typeof BridgeRequest>;

export const BridgeError = z.object({ code: z.string(), message: z.string() });

export const BridgeResponse = z.object({
  source: z.literal(BRIDGE_EXT_SOURCE),
  id: z.string(),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: BridgeError.optional(),
});
export type BridgeResponse = z.infer<typeof BridgeResponse>;

export const BridgeHello = z.object({
  source: z.literal(BRIDGE_EXT_SOURCE),
  type: z.literal('hello'),
  version: z.string(),
  protocol: z.number().int(),
});
export type BridgeHello = z.infer<typeof BridgeHello>;

/** Pushed by the extension: the user switched to another tab or page (side panel only). */
export const BridgeEvent = z.object({ source: z.literal(BRIDGE_EXT_SOURCE), type: z.literal('event'), name: z.enum(['activeTabChanged']) });
export type BridgeEvent = z.infer<typeof BridgeEvent>;
export type BridgeEventName = BridgeEvent['name'];

/** Sent by the web UI to ask the extension to (re-)announce itself. */
export const BridgePing = z.object({ source: z.literal(BRIDGE_WEB_SOURCE), type: z.literal('ping') });
export type BridgePing = z.infer<typeof BridgePing>;
