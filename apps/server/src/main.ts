import { chmodSync, mkdirSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { MCP_PATH } from '@memory-catch/contract';
import { createCore, createLogger, MacKeychain } from '@memory-catch/core';
import { createApp } from './app';
import { loadConfig, VERSION } from './config';

const config = loadConfig();
const logger = createLogger(config.logLevel);
mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
try {
  chmodSync(config.dataDir, 0o700); // folders from earlier versions could be read by other accounts
} catch {
  // not our folder, or a file system without permissions
}

const core = createCore({
  dataDir: config.dataDir,
  version: VERSION,
  selfOrigins: [`http://localhost:${config.port}`, `http://127.0.0.1:${config.port}`],
  logger,
  env: config.settingsEnv,
  fakeLlm: config.fakeLlm,
  hfEndpoint: config.hfEndpoint,
  extensionDir: config.extensionDir,
  mcpUrl: `http://localhost:${config.port}${MCP_PATH}`,
  vault: new MacKeychain({ scope: config.dataDir }),
});
const app = createApp(core, { port: config.port, version: VERSION, webDir: config.webDir, dev: config.dev, logger });

const server = serve({ fetch: app.fetch, port: config.port, hostname: '127.0.0.1' }, (info) => {
  logger.info(`Memory-Catch ${VERSION} 已启动：http://localhost:${info.port}`);
  logger.info(`数据目录：${config.dataDir}`);
  if (!config.webDir) logger.warn('没有找到构建好的界面（apps/web/dist），目前只提供 API');
  if (config.fakeLlm) logger.warn('正在使用演示用的规则模型（MEMORY_CATCH_FAKE_LLM=1）');
});
core.start();

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    logger.error(`端口 ${config.port} 已被占用。Memory-Catch 可能已经在运行，或用 MEMORY_CATCH_PORT 换一个端口。`);
  } else {
    logger.error('服务启动失败', error);
  }
  process.exit(1);
});

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  logger.info(`收到 ${signal}，正在关闭…`);
  server.close();
  await core.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
