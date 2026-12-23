import { EXTENSION_TOKEN_HEADER, MCP_PATH, type ErrorBody } from '@memory-catch/contract';
import type { ExtensionCaller } from '@memory-catch/core';
import type { MiddlewareHandler } from 'hono';

export interface SecurityOptions {
  port: number;
  /** Extra exact origins (e.g. the Vite dev server). */
  extraOrigins?: string[];
  /** Whether this browser extension may use the service. */
  extensionAllowed(caller: ExtensionCaller): boolean;
}

const err = (code: ErrorBody['error']['code'], message: string): ErrorBody => ({ error: { code, message } });

export function allowedHosts(port: number): string[] {
  return [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`];
}

const EXTENSION_ORIGIN = /^(?:chrome|moz)-extension:\/\/([^/]+)$/;

export function isOwnOrigin(origin: string, port: number, extra: string[] = []): boolean {
  return [`http://localhost:${port}`, `http://127.0.0.1:${port}`, `http://[::1]:${port}`, ...extra].includes(origin);
}

/** Everything that gives access to data; the rest is the interface itself (plain files). */
export const isDataPath = (path: string) => path === '/api' || path.startsWith('/api/') || path === MCP_PATH || path.startsWith(`${MCP_PATH}/`);

/**
 * The service is only for this computer's Memory-Catch interface, the extensions the user allowed, and programs
 * the user runs:
 * - Host must be a loopback name (defeats DNS rebinding),
 * - web pages of other sites may not touch the data (Origin, Sec-Fetch-Site),
 * - browser extensions have to be known (see PairingService),
 * - writes must be JSON (or PDF for uploads), which plain HTML forms cannot send.
 */
export function securityMiddleware(opts: SecurityOptions): MiddlewareHandler {
  const hosts = allowedHosts(opts.port);
  return async (c, next) => {
    // @hono/node-server builds the request URL from the Host header, so this is the Host the client sent
    const host = new URL(c.req.url).host.toLowerCase();
    if (!hosts.includes(host)) return c.json(err('forbidden', 'Host 不被允许'), 403);

    const origin = c.req.header('origin');
    const extensionId = EXTENSION_ORIGIN.exec(origin ?? '')?.[1] ?? null;
    if (origin && !extensionId && !isOwnOrigin(origin, opts.port, opts.extraOrigins)) return c.json(err('forbidden', '来源不被允许'), 403);

    if (isDataPath(c.req.path)) {
      const site = c.req.header('sec-fetch-site');
      // Cross-site requests without an Origin (e.g. <img src> or links from other sites) may not touch the data.
      // Loading the interface itself is fine: the extension's side panel embeds it with exactly such a request.
      if (!origin && site === 'cross-site') return c.json(err('forbidden', '来源不被允许'), 403);

      const token = c.req.header(EXTENSION_TOKEN_HEADER) ?? null;
      // An extension's plain reads carry no Origin. "none" that is not an address the user opened comes from one.
      const quietExtension = !origin && site === 'none' && (c.req.header('sec-fetch-mode') ?? 'navigate') !== 'navigate';
      if ((extensionId || token || quietExtension) && !opts.extensionAllowed({ originId: extensionId, token, userAgent: c.req.header('user-agent') })) {
        return c.json(err('extension_not_paired', '这个浏览器扩展还没有得到允许。请打开 Memory-Catch 的「设置 → 连接」允许它。'), 403);
      }
    }

    const method = c.req.method;
    if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
      const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
      const isPdfUpload = method === 'PUT' && /\/items\/\d+\/pdf$/.test(c.req.path);
      if (isPdfUpload ? type !== 'application/pdf' : type !== '' && type !== 'application/json') {
        return c.json(err('unsupported_media_type', isPdfUpload ? '需要 application/pdf' : '需要 application/json'), 415);
      }
    }
    await next();
  };
}
