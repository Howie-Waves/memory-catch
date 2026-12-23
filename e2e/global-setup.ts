import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePdf } from '../packages/core/src/test/pdf';
import { SERVER, SERVER_PORT, SITE_PORT } from './env';

const root = fileURLToPath(new URL('..', import.meta.url));
const siteDir = join(root, 'e2e/fixtures/site');

/** Serves the fixture pages (plus a generated PDF) on SITE_PORT. */
function startSite(): http.Server {
  const pdf = makePdf(['KV cache quantization halves inference memory.', 'Group-wise INT4 keeps accuracy on long context.'], {
    title: 'KV Cache Quantization for Long-Context Inference',
    author: 'E. Example',
  });
  const server = http.createServer((req, res) => {
    const name = (req.url ?? '/').split('?')[0]!.replace(/^\/+/, '');
    if (name === 'paper.pdf') {
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': pdf.byteLength });
      res.end(req.method === 'HEAD' ? undefined : Buffer.from(pdf));
      return;
    }
    const file = join(siteDir, name);
    if (!name || !existsSync(file)) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(readFileSync(file));
  });
  server.listen(SITE_PORT, '127.0.0.1');
  return server;
}

async function waitForHealth(timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${SERVER}/api/v1/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Memory-Catch server did not become healthy');
}

export default async function globalSetup() {
  for (const required of ['apps/server/dist/server.mjs', 'apps/web/dist/index.html', 'apps/extension/dist/manifest.json']) {
    if (!existsSync(join(root, required))) throw new Error(`${required} is missing — run "pnpm build" first (pnpm test:e2e does this).`);
  }
  const home = join(root, `e2e/.tmp/home-${SERVER_PORT}`);
  rmSync(home, { recursive: true, force: true });
  mkdirSync(home, { recursive: true });

  const site = startSite();
  const server: ChildProcess = spawn(process.execPath, [join(root, 'apps/server/dist/server.mjs')], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      MEMORY_CATCH_PORT: String(SERVER_PORT),
      MEMORY_CATCH_HOME: home,
      MEMORY_CATCH_FAKE_LLM: '1',
      MEMORY_CATCH_EMBEDDER: 'fake',
      MEMORY_CATCH_LOG_LEVEL: 'warn',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  await waitForHealth(20_000);

  return async () => {
    server.kill('SIGTERM');
    await new Promise<void>((resolve) => site.close(() => resolve()));
  };
}
