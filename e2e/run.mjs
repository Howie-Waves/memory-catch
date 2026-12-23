/**
 * Runs the end-to-end tests, every file at the same time with its own service, port and data.
 * Usage: node run.mjs [part of a file name]
 */
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const only = process.argv.slice(2).find((arg) => !arg.startsWith('-')) ?? '';
const files = readdirSync(join(root, 'tests')).filter((file) => file.endsWith('.spec.ts') && file.includes(only));
if (!files.length) throw new Error(`no test file matches "${only}"`);

const run = (file, index) =>
  new Promise((resolve) => {
    const child = spawn('npx', ['playwright', 'test', `tests/${file}`], {
      cwd: root,
      env: { ...process.env, MC_E2E_PORT: String(17751 + index * 10), FORCE_COLOR: process.stdout.isTTY ? '1' : '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // printed as a whole when the file is done: lines of different files would get mixed up
    const output = [];
    child.stdout.on('data', (chunk) => output.push(chunk));
    child.stderr.on('data', (chunk) => output.push(chunk));
    child.on('close', (code) => {
      process.stdout.write(`\n── ${file}\n${Buffer.concat(output)}`);
      resolve(code ?? 1);
    });
  });

const codes = await Promise.all(files.map(run));
process.exitCode = codes.some(Boolean) ? 1 : 0;
