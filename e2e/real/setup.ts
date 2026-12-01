import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { REAL_PORT, REAL_SERVER, REAL_TMP } from './env';

const root = fileURLToPath(new URL('../..', import.meta.url));
const userHome = process.env.MEMORY_CATCH_HOME ?? join(homedir(), '.memory-catch');

interface Endpoint {
  format: string;
  baseUrl: string;
  apiKey: string | null;
  model: string;
}

/** The chat model saved in your own Memory-Catch, read-only. The key is handed to the test server, never printed. */
function savedEndpoint(): Endpoint {
  const file = join(userHome, 'memory-catch.db');
  if (!existsSync(file)) throw new Error(`没有找到 ${file}：先启动 Memory-Catch，并在设置页配置对话模型。`);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'llm.chat'").get() as { value: string } | undefined;
    const endpoint = row ? (JSON.parse(row.value) as Endpoint | null) : null;
    if (!endpoint) throw new Error('还没有配置对话模型：先在 Memory-Catch 的设置页配置。');
    return endpoint;
  } finally {
    db.close();
  }
}

async function waitForHealth(timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fetch(`${REAL_SERVER}/api/v1/health`).then((r) => r.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`测试服务没有启动，见 ${join(REAL_TMP, 'server.log')}`);
}

export default async function setup() {
  for (const required of ['apps/server/dist/server.mjs', 'apps/web/dist/index.html', 'apps/extension/dist/manifest.json']) {
    if (!existsSync(join(root, required))) throw new Error(`${required} 不存在：先运行 pnpm build`);
  }
  // MEMORY_CATCH_REAL_DEMO_MODEL=1: real pages and extension, rule-based model (checks capture without spending tokens)
  const demoModel = process.env.MEMORY_CATCH_REAL_DEMO_MODEL === '1';
  const endpoint: Endpoint = demoModel ? { format: 'openai', baseUrl: 'http://127.0.0.1:9/v1', apiKey: null, model: 'demo' } : savedEndpoint();
  rmSync(REAL_TMP, { recursive: true, force: true });
  const home = join(REAL_TMP, 'home');
  mkdirSync(home, { recursive: true });
  // reuse the downloaded local embedding model instead of fetching ~120MB again
  if (existsSync(join(userHome, 'models'))) symlinkSync(join(userHome, 'models'), join(home, 'models'));

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    MEMORY_CATCH_PORT: String(REAL_PORT),
    MEMORY_CATCH_HOME: home,
    MEMORY_CATCH_LLM_FORMAT: endpoint.format,
    MEMORY_CATCH_LLM_BASE_URL: endpoint.baseUrl,
    MEMORY_CATCH_LLM_MODEL: endpoint.model,
    MEMORY_CATCH_LOG_LEVEL: 'info',
  };
  if (endpoint.apiKey) env.MEMORY_CATCH_LLM_API_KEY = endpoint.apiKey;
  delete env.MEMORY_CATCH_FAKE_LLM;
  if (demoModel) env.MEMORY_CATCH_FAKE_LLM = '1';
  delete env.MEMORY_CATCH_EMBEDDER;

  const log = createWriteStream(join(REAL_TMP, 'server.log'));
  // through run.mjs, so proxy handling is exactly what `pnpm start` does
  const server = spawn(process.execPath, [join(root, 'scripts/run.mjs'), process.execPath, join(root, 'apps/server/dist/server.mjs')], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout!.pipe(log);
  server.stderr!.pipe(log);
  await waitForHealth(30_000);
  // fail in seconds, not after a 10-minute wait, when the model can't be reached from here
  const probe = demoModel ? { ok: true, error: null } : await fetch(`${REAL_SERVER}/api/v1/settings/test-llm`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: { format: endpoint.format, baseUrl: endpoint.baseUrl, model: endpoint.model, apiKey: endpoint.apiKey ?? '' } }),
  }).then((r) => r.json() as Promise<{ ok: boolean; error: { message: string } | null }>);
  if (!probe.ok) {
    server.kill('SIGTERM');
    throw new Error(`连不上模型：${probe.error?.message}。先运行 pnpm check-model 看看是哪一步的问题。`);
  }
  console.log(`\n真实网页测试：模型 ${endpoint.model}（${endpoint.format}），临时资料库 ${home}\n`);

  return async () => {
    server.kill('SIGTERM');
    await new Promise((resolve) => server.once('exit', resolve));
  };
}
