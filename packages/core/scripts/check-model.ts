/**
 * One-step connection check: is the service running, can this Mac reach the model
 * provider, and do the saved Key and model work? Prints a plain-language verdict.
 * Costs at most one tiny model call (a few tokens). Never changes any data.
 *
 *   pnpm check-model
 */
import { lookup } from 'node:dns/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { ProviderFormat } from '@memory-catch/contract';
import { createCore, createLogger, FakeEmbedder, type LlmEndpoint } from '../src/index';

const PORT = Number(process.env.MEMORY_CATCH_PORT ?? 7749);
const home = process.env.MEMORY_CATCH_HOME ?? join(homedir(), '.memory-catch');
const ok = (s: string) => console.log(`  ✓ ${s}`);
const bad = (s: string) => console.log(`  ✗ ${s}`);
const note = (s: string) => console.log(`    ${s}`);
const step = (n: number, s: string) => console.log(`\n${n}. ${s}`);

function fail(...fix: string[]): never {
  console.log('\n结论：没通过。怎么办：');
  for (const line of fix) console.log(`  → ${line}`);
  console.log('');
  process.exit(1);
}

function savedEndpoint(): LlmEndpoint | null {
  const { MEMORY_CATCH_LLM_FORMAT: format, MEMORY_CATCH_LLM_BASE_URL: baseUrl, MEMORY_CATCH_LLM_API_KEY: apiKey, MEMORY_CATCH_LLM_MODEL: model } = process.env;
  if (format && baseUrl && model) return { format: format as ProviderFormat, baseUrl, apiKey: apiKey ?? null, model };
  const file = join(home, 'memory-catch.db');
  if (!existsSync(file)) return null;
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'llm.chat'").get() as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as LlmEndpoint | null) : null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

console.log('\nMemory-Catch 连接检查');

// 1. the local service
step(1, '本地服务');
const serviceUp = await fetch(`http://127.0.0.1:${PORT}/api/v1/health`, { signal: AbortSignal.timeout(3000) })
  .then((r) => r.ok)
  .catch(() => false);
if (serviceUp) ok(`正在运行：http://localhost:${PORT}`);
else {
  bad(`没有在运行（http://localhost:${PORT} 打不开）`);
  note('不影响下面的检查，但要用 Memory-Catch，需要先在终端运行 pnpm start（或 pnpm service:install 让它常驻）');
}

// 2. the saved model settings
step(2, '模型配置');
const endpoint = savedEndpoint();
if (!endpoint) fail(`打开 http://localhost:${PORT}/settings，填好服务商、Base URL、API Key 和模型名，点「保存」后再运行一次。`);
ok(`${endpoint.model} · ${endpoint.format === 'anthropic' ? 'Anthropic' : 'OpenAI'} 兼容 · ${endpoint.baseUrl}`);
if (!endpoint.apiKey) note('没有保存 API Key（本地模型或 CC Switch 代理可以不填）');

// 3. the network path
step(3, '网络能不能到达模型服务');
const host = new URL(endpoint.baseUrl).hostname;
const { address } = await lookup(host).catch(() => ({ address: '' }));
if (!address) fail(`域名 ${host} 解析失败：检查 Base URL 有没有拼错，以及网络是否正常。`);
const fakeIp = /^198\.1[89]\./.test(address);
note(`${host} → ${address}${fakeIp ? '（Clash 等代理软件的虚拟地址，说明这条连接被 TUN 接管了）' : ''}`);
const viaProxy = process.env.NODE_USE_ENV_PROXY === '1' && !(process.env.NO_PROXY ?? '').split(',').some((d) => d && (host === d.replace(/^\./, '') || host.endsWith(d.startsWith('.') ? d : `.${d}`)));
note(viaProxy ? '这个地址会经过你设置的 HTTPS_PROXY' : '这个地址不经过 HTTPS_PROXY（直连，或由 TUN 接管）');

const reach = await fetch(endpoint.baseUrl, { signal: AbortSignal.timeout(10000) }).then(
  (r) => ({ status: r.status, code: '' }),
  (e: { cause?: { code?: string } }) => ({ status: 0, code: e.cause?.code ?? 'UNKNOWN' }),
);
if (reach.status) ok(`连通了（服务器返回 HTTP ${reach.status}，这一步只看能不能连上）`);
else {
  bad(`连不上（${reach.code}）`);
  if (reach.code === 'ERR_SSL_PACKET_LENGTH_TOO_LONG' || reach.code.includes('SSL') || reach.code === 'ECONNRESET') {
    fail(
      `请求被代理节点拦下了：连接 ${host} 时收到的不是正常的加密连接。`,
      `你开着 TUN，需要让 ${host} 不经过代理节点。在 Clash Verge 里任选一种：`,
      `  ① 切到「规则」模式（国内网站自动直连）；`,
      `  ② 留在全局模式，在「虚拟网卡模式」的设置里把 ${address === '' || fakeIp ? `${host} 的真实 IP` : `${address}/32`} 加进排除网段；`,
      `  ③ 在 Clash 里把全局模式选中的节点换成一个不拦截国内网站的节点。`,
      '改完后再运行一次这个检查。',
    );
  }
  if (reach.code === 'ECONNREFUSED' && viaProxy) fail('代理软件没在运行：打开 Clash，或者去掉终端里的 HTTPS_PROXY 设置。');
  fail(`检查 Base URL 是否正确（${endpoint.baseUrl}），以及网络/代理是否正常。`);
}

// 4. the key and the model (one tiny request)
step(4, 'API Key 和模型名（发一个很小的请求）');
const core = createCore({ dataDir: join(homedir(), '.memory-catch-smoke'), dbPath: ':memory:', embedder: new FakeEmbedder(), logger: createLogger('silent') });
const test = await core.testLlm(endpoint);
await core.close();
if (!test.ok) {
  bad(test.error?.message ?? '失败');
  const hints: Record<string, string> = {
    auth: '在设置页重新粘贴 API Key（注意不要带空格），保存后再运行一次。',
    not_found: `检查模型名和 Base URL。${endpoint.format === 'anthropic' ? '你选的是 Anthropic 兼容格式，Base URL 不要以 /v1 结尾。' : 'OpenAI 兼容格式的 Base URL 一般以 /v1 结尾。'}也可以在设置页点「获取模型列表」挑一个。`,
    rate_limit: '额度不够或请求太频繁：去服务商控制台看看余额，稍后再试。',
    bad_request: '服务商不接受这个请求：多半是「接口格式」选错了（OpenAI 兼容 / Anthropic 兼容），换一个试试。',
  };
  fail(hints[test.error?.code ?? ''] ?? '把上面这行错误信息发给我。');
}
ok(`模型回复正常（${test.latencyMs} ms）：${test.sample}`);

console.log(`\n结论：全部通过 ✓${serviceUp ? '' : '（记得先 pnpm start 启动服务）'}`);
console.log('想做更完整的测试（让模型理解 3 个示例网页、再对话一轮，花几分钱）：pnpm smoke\n');
