/**
 * Development: API server (auto-restart) + Vite dev server (hot reload) + extension watcher.
 * Open http://localhost:5173 and, in the extension popup settings, set the service URL to it.
 */
import { spawn } from 'node:child_process';

const tasks = [
  { name: 'server', color: 36, args: ['--filter', '@memory-catch/server', 'dev'] },
  { name: 'web', color: 35, args: ['--filter', '@memory-catch/web', 'dev'] },
  { name: 'ext', color: 33, args: ['--filter', '@memory-catch/extension', 'watch'] },
];

const children = tasks.map(({ name, color, args }) => {
  const child = spawn('pnpm', args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
  const prefix = `\x1b[${color}m${name.padEnd(6)}\x1b[0m│ `;
  const pipe = (stream, out) => {
    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) out.write(prefix + line + '\n');
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => process.stdout.write(`${prefix}exited (${code})\n`));
  return child;
});

const stop = () => {
  for (const child of children) child.kill('SIGTERM');
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
