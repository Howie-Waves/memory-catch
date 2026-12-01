import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_BASE, type ErrorBody } from '@memory-catch/contract';
import { AppError, type Core, type Logger } from '@memory-catch/core';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { ZodError } from 'zod';
import { securityMiddleware } from './http/security';
import { createApiRoutes } from './routes/api';

export interface AppOptions {
  port: number;
  version: string;
  webDir: string | null;
  dev?: boolean;
  logger: Logger;
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: http:",
  "font-src 'self' data:",
  "connect-src 'self'",
  // the extension's side panel embeds the UI in an iframe
  "frame-ancestors 'self' chrome-extension: moz-extension:",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const NO_UI_PAGE = `<!doctype html><meta charset="utf-8"><title>Memory-Catch</title>
<body style="font-family:system-ui;max-width:640px;margin:15vh auto;padding:0 24px;line-height:1.6">
<h1>Memory-Catch 服务正在运行</h1>
<p>界面还没有构建。请在项目根目录运行 <code>pnpm build</code>，或开发时运行 <code>pnpm dev</code>。</p>
<p>API 文档：<a href="${API_BASE}/openapi.json">${API_BASE}/openapi.json</a></p></body>`;

export function createApp(core: Core, opts: AppOptions): Hono {
  const app = new Hono();
  const devOrigins = opts.dev ? ['http://localhost:5173', 'http://127.0.0.1:5173'] : [];

  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
  });
  app.use('*', securityMiddleware({ port: opts.port, extraOrigins: devOrigins }));

  app.route(API_BASE, createApiRoutes(core, { version: opts.version, port: opts.port }));
  app.all(`${API_BASE}/*`, (c) => c.json({ error: { code: 'not_found', message: '接口不存在' } } satisfies ErrorBody, 404));

  if (opts.webDir) {
    const webDir = opts.webDir;
    app.use('*', async (c, next) => {
      await next();
      c.header('Content-Security-Policy', CSP);
      if (c.res.headers.get('content-type')?.includes('text/html')) c.header('Cache-Control', 'no-cache');
    });
    app.use('/assets/*', async (c, next) => {
      await next();
      if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
    });
    app.use('*', serveStatic({ root: webDir }));
    // single-page app: unknown paths render the shell
    app.get('*', (c) => c.html(readFileSync(join(webDir, 'index.html'), 'utf8')));
  } else {
    app.get('*', (c) => c.html(NO_UI_PAGE));
  }

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: { code: error.code, message: error.message, details: error.details } } satisfies ErrorBody, error.status as 400);
    }
    if (error instanceof ZodError) {
      return c.json(
        { error: { code: 'bad_request', message: '请求参数不合法', details: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } } satisfies ErrorBody,
        400,
      );
    }
    if (error instanceof HTTPException) {
      return c.json({ error: { code: error.status === 413 ? 'payload_too_large' : 'bad_request', message: error.message } } satisfies ErrorBody, error.status);
    }
    opts.logger.error(`请求失败 ${c.req.method} ${c.req.path}`, error);
    return c.json({ error: { code: 'internal', message: '服务内部错误' } } satisfies ErrorBody, 500);
  });

  return app;
}
