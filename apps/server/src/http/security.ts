import type { ErrorBody } from '@memory-catch/contract';
import type { MiddlewareHandler } from 'hono';

export interface SecurityOptions {
  port: number;
  /** Extra exact origins (e.g. the Vite dev server). */
  extraOrigins?: string[];
}

const err = (code: ErrorBody['error']['code'], message: string): ErrorBody => ({ error: { code, message } });

export function allowedHosts(port: number): string[] {
  return [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`];
}

export function isAllowedOrigin(origin: string, port: number, extra: string[] = []): boolean {
  if (origin.startsWith('chrome-extension://') || origin.startsWith('moz-extension://')) return true;
  return [`http://localhost:${port}`, `http://127.0.0.1:${port}`, `http://[::1]:${port}`, ...extra].includes(origin);
}

/**
 * The API is only for the local Memory-Catch UI and extension:
 * - Host must be a loopback name (defeats DNS rebinding),
 * - Origin, when sent, must be Memory-Catch itself or a browser extension (defeats cross-site calls),
 * - writes must be JSON (or PDF for uploads), which plain HTML forms cannot send.
 */
export function securityMiddleware(opts: SecurityOptions): MiddlewareHandler {
  const hosts = allowedHosts(opts.port);
  return async (c, next) => {
    // @hono/node-server builds the request URL from the Host header, so this is the Host the client sent
    const host = new URL(c.req.url).host.toLowerCase();
    if (!hosts.includes(host)) return c.json(err('forbidden', 'Host 不被允许'), 403);

    const origin = c.req.header('origin');
    const originAllowed = origin ? isAllowedOrigin(origin, opts.port, opts.extraOrigins) : false;
    if (origin && !originAllowed) return c.json(err('forbidden', '来源不被允许'), 403);
    // Cross-site requests without an Origin (e.g. <img src> or links from other sites) may not touch the API.
    // Loading the UI itself is fine: the extension's side panel embeds it with exactly such a request.
    const isApi = c.req.path.startsWith('/api/');
    if (isApi && !origin && c.req.header('sec-fetch-site') === 'cross-site') return c.json(err('forbidden', '来源不被允许'), 403);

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
