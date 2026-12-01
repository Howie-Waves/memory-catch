#!/usr/bin/env node
/**
 * Keeps the Memory-Catch service running in the background (macOS launchd): it
 * starts at login and restarts if it stops.
 *   pnpm service:install [--dry-run] | pnpm service:uninstall | pnpm service:status
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LABEL = 'dev.memory-catch.server';
const root = fileURLToPath(new URL('..', import.meta.url));
const plistPath = join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const dataDir = process.env.MEMORY_CATCH_HOME ?? join(homedir(), '.memory-catch');
const domain = `gui/${userInfo().uid}`;
const [command = 'status', ...flags] = process.argv.slice(2);

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function plist() {
  // carry over what the service needs from the current shell: proxies, custom data dir/port.
  // PATH is rebuilt rather than copied: version managers (fnm, nvm) put per-shell paths in it that vanish later.
  const path = [dirname(process.execPath), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');
  const keep = ['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'MEMORY_CATCH_HOME', 'MEMORY_CATCH_PORT', 'MEMORY_CATCH_HF_ENDPOINT'];
  const env = [['PATH', path], ...keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]])]
    .map(([k, v]) => `      <key>${k}</key><string>${xml(v)}</string>`)
    .join('\n');
  const log = join(dataDir, 'logs', 'server.log');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key><string>${LABEL}</string>
    <key>ProgramArguments</key>
    <array>
      <string>${xml(process.execPath)}</string>
      <string>${xml(join(root, 'scripts', 'start.mjs'))}</string>
    </array>
    <key>WorkingDirectory</key><string>${xml(root)}</string>
    <key>EnvironmentVariables</key>
    <dict>
${env}
    </dict>
    <key>RunAtLoad</key><true/>
    <key>KeepAlive</key><true/>
    <key>ThrottleInterval</key><integer>10</integer>
    <key>StandardOutPath</key><string>${xml(log)}</string>
    <key>StandardErrorPath</key><string>${xml(log)}</string>
  </dict>
</plist>
`;
}

function launchctl(...args) {
  try {
    return execFileSync('launchctl', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    return null;
  }
}

if (process.platform !== 'darwin') {
  console.log('自动启动目前只支持 macOS。在其他系统上，可以用系统的任务计划（Windows 任务计划程序、Linux systemd --user）运行：');
  console.log(`  ${process.execPath} ${join(root, 'scripts', 'start.mjs')}`);
  process.exit(0);
}

switch (command) {
  case 'install': {
    if (!existsSync(join(root, 'apps/server/dist/server.mjs'))) {
      console.error('请先运行 pnpm build');
      process.exit(1);
    }
    if (flags.includes('--dry-run')) {
      console.log(`# would write ${plistPath}\n`);
      console.log(plist());
      break;
    }
    mkdirSync(join(dataDir, 'logs'), { recursive: true });
    mkdirSync(join(homedir(), 'Library', 'LaunchAgents'), { recursive: true });
    launchctl('bootout', `${domain}/${LABEL}`);
    writeFileSync(plistPath, plist());
    if (launchctl('bootstrap', domain, plistPath) === null) {
      console.error('launchctl 加载失败，可以手动运行：launchctl bootstrap', domain, plistPath);
      process.exit(1);
    }
    console.log(`✓ 已安装：Memory-Catch 会在登录时自动启动，停止后自动重启。\n  日志：${join(dataDir, 'logs', 'server.log')}`);
    break;
  }
  case 'uninstall':
    launchctl('bootout', `${domain}/${LABEL}`);
    rmSync(plistPath, { force: true });
    console.log('✓ 已移除自动启动');
    break;
  default: {
    const info = launchctl('print', `${domain}/${LABEL}`);
    if (!info) {
      console.log('未安装自动启动（pnpm service:install 安装）');
      break;
    }
    const state = /state = (\w+)/.exec(info)?.[1] ?? 'unknown';
    console.log(`自动启动：已安装，状态 ${state}`);
  }
}
