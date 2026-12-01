#!/usr/bin/env node
/** pnpm start / pnpm start:demo — runs the built service. */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = join(root, 'apps/server/dist/server.mjs');
if (!existsSync(server) || !existsSync(join(root, 'apps/web/dist/index.html'))) {
  console.error('Memory-Catch 还没有构建，请先运行：pnpm build');
  process.exit(1);
}
const flags = process.argv.includes('--demo') ? ['--demo'] : [];
const child = spawn(process.execPath, [join(root, 'scripts/run.mjs'), ...flags, process.execPath, server], {
  stdio: 'inherit',
  env: { ...process.env, NODE_ENV: 'production' },
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 0));
