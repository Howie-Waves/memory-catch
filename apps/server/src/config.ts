import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT, ProviderFormat } from '@memory-catch/contract';
import type { LogLevel, SettingsEnv } from '@memory-catch/core';

export const VERSION = '0.1.0';

export interface ServerConfig {
  port: number;
  dataDir: string;
  /** Built web UI to serve; null = API only. */
  webDir: string | null;
  /** The built browser extension, for the install guide. */
  extensionDir: string | null;
  /** Allow the Vite dev server origin. */
  dev: boolean;
  fakeLlm: boolean;
  logLevel: LogLevel;
  hfEndpoint?: string;
  settingsEnv: SettingsEnv;
}

function defaultWebDir(): string | null {
  // works from both apps/server/src (tsx) and apps/server/dist (bundle)
  const candidate = fileURLToPath(new URL('../../web/dist', import.meta.url));
  return existsSync(join(candidate, 'index.html')) ? candidate : null;
}

function defaultExtensionDir(): string | null {
  const candidate = fileURLToPath(new URL('../../extension/dist', import.meta.url));
  return existsSync(join(candidate, 'manifest.json')) ? candidate.replace(/\/$/, '') : null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = Number(env.MEMORY_CATCH_PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`MEMORY_CATCH_PORT 不是有效端口：${env.MEMORY_CATCH_PORT}`);
  const format = ProviderFormat.safeParse(env.MEMORY_CATCH_LLM_FORMAT);
  const embedder = env.MEMORY_CATCH_EMBEDDER;
  return {
    port,
    dataDir: resolve(env.MEMORY_CATCH_HOME ?? join(homedir(), '.memory-catch')),
    webDir: env.MEMORY_CATCH_WEB_DIR ? resolve(env.MEMORY_CATCH_WEB_DIR) : defaultWebDir(),
    extensionDir: defaultExtensionDir(),
    dev: env.MEMORY_CATCH_DEV === '1',
    fakeLlm: env.MEMORY_CATCH_FAKE_LLM === '1',
    logLevel: (env.MEMORY_CATCH_LOG_LEVEL as LogLevel | undefined) ?? 'info',
    hfEndpoint: env.MEMORY_CATCH_HF_ENDPOINT ?? env.HF_ENDPOINT,
    settingsEnv: {
      llm: {
        format: format.success ? format.data : undefined,
        baseUrl: env.MEMORY_CATCH_LLM_BASE_URL,
        apiKey: env.MEMORY_CATCH_LLM_API_KEY,
        model: env.MEMORY_CATCH_LLM_MODEL,
      },
      embedder: embedder === 'local' || embedder === 'openai' || embedder === 'off' || embedder === 'fake' ? embedder : undefined,
      localModel: env.MEMORY_CATCH_LOCAL_MODEL,
    },
  };
}
