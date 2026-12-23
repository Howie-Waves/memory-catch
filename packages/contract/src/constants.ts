/**
 * Plain constants without any runtime dependency (no zod), importable from
 * size-sensitive bundles such as content scripts: `@memory-catch/contract/constants`.
 */
export const APP_NAME = 'memory-catch';
export const API_VERSION = 'v1';
export const API_BASE = '/api/v1';
export const DEFAULT_PORT = 7749;
/** The browser extension proves who it is with this header (see "pairing" in the settings contract). */
export const EXTENSION_TOKEN_HEADER = 'x-memory-catch-extension';
/** Where AI tools connect (Model Context Protocol, Streamable HTTP). */
export const MCP_PATH = '/mcp';

/** What kind of resource a saved page is. */
export const ITEM_KINDS = ['paper', 'article', 'docs', 'repo', 'video', 'discussion', 'news', 'product', 'reference', 'other'] as const;

export const BRIDGE_WEB_SOURCE = 'memory-catch-web';
export const BRIDGE_EXT_SOURCE = 'memory-catch-ext';
export const BRIDGE_PROTOCOL_VERSION = 1;

/** Hard cap on extracted text the extension sends per tab. */
export const MAX_CAPTURE_TEXT_CHARS = 500_000;
/** Max tabs per capture request; larger captures are batched under one clientSessionKey. */
export const MAX_TABS_PER_CAPTURE = 20;
export const MAX_PDF_BYTES = 50 * 1024 * 1024;
