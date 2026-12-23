#!/usr/bin/env node
/**
 * Cross-platform launcher: runs a command with the environment Memory-Catch needs
 * (outbound requests honour HTTPS_PROXY / NO_PROXY via Node's NODE_USE_ENV_PROXY).
 *   node scripts/run.mjs [--demo] [--dev] <command> [args…]
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const flags = new Set();
while (args[0]?.startsWith('--')) flags.add(args.shift());
if (!args.length) {
  console.error('usage: node scripts/run.mjs [--demo] [--dev] <command> [args…]');
  process.exit(2);
}

const env = { ...process.env };
const hasProxy = ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'].some((k) => process.env[k]);
// Model providers in mainland China are reached directly: proxy nodes (especially in global mode)
// often refuse them, and they need no proxy anyway. MEMORY_CATCH_PROXY_ALL=1 turns this off.
// A leading dot matters: Node matches subdomains only for '.domain' entries.
const DIRECT_HOSTS = ['.bigmodel.cn', '.stepfun.com', '.deepseek.com', '.moonshot.cn', '.aliyuncs.com', '.siliconflow.cn', '.volces.com', '.minimaxi.com', '.baidubce.com', '.hunyuan.cloud.tencent.com'];
if (hasProxy && env.MEMORY_CATCH_PROXY_ALL !== '1') {
  for (const key of ['NO_PROXY', 'no_proxy']) {
    const current = (env[key] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    env[key] = [...new Set([...current, ...DIRECT_HOSTS])].join(',');
  }
}
if (hasProxy && env.NODE_USE_ENV_PROXY === undefined) {
  env.NODE_USE_ENV_PROXY = '1';
  // Node flags its env-proxy support as experimental; that is expected here
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --disable-warning=UNDICI-EHPA`.trim();
}
if (flags.has('--dev')) env.MEMORY_CATCH_DEV = '1';
if (flags.has('--demo')) {
  const home = process.env.MEMORY_CATCH_HOME ?? join(root, '.demo-data');
  // Search by meaning uses the real model if it is there already (`pnpm eval:search` downloads it), otherwise a
  // stand-in that only compares words: trying the demo should not take a download.
  const downloaded = existsSync(join(home, 'models/Xenova/multilingual-e5-small/onnx/model_quantized.onnx'));
  Object.assign(env, {
    MEMORY_CATCH_FAKE_LLM: '1',
    MEMORY_CATCH_EMBEDDER: process.env.MEMORY_CATCH_EMBEDDER ?? (downloaded ? 'local' : 'fake'),
    MEMORY_CATCH_HOME: home,
  });
}

const [command, ...rest] = args;
const child = spawn(command, rest, { stdio: 'inherit', env, shell: process.platform === 'win32' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
