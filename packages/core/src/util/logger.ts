export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

export interface Logger {
  debug(message: string, extra?: unknown): void;
  info(message: string, extra?: unknown): void;
  warn(message: string, extra?: unknown): void;
  error(message: string, extra?: unknown): void;
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

/** Redacts anything that looks like an API key before it reaches the log. */
export function redact(text: string): string {
  return text
    .replace(/(sk|pk|ak)-[A-Za-z0-9_-]{8,}/g, '$1-***')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, '$1***')
    .replace(/("?(?:api[_-]?key|authorization|x-api-key)"?\s*[:=]\s*"?)[^",\s}]+/gi, '$1***');
}

export function createLogger(level: LogLevel = 'info'): Logger {
  const threshold = ORDER[level];
  const write = (lvl: Exclude<LogLevel, 'silent'>, message: string, extra?: unknown) => {
    if (ORDER[lvl] < threshold) return;
    const time = new Date().toISOString().slice(11, 19);
    let line = `[${time}] ${lvl.toUpperCase().padEnd(5)} ${message}`;
    if (extra !== undefined) {
      const detail = extra instanceof Error ? extra.message : typeof extra === 'string' ? extra : JSON.stringify(extra);
      line += ` ${detail}`;
    }
    const out = redact(line);
    if (lvl === 'error' || lvl === 'warn') console.error(out);
    else console.log(out);
  };
  return {
    debug: (m, e) => write('debug', m, e),
    info: (m, e) => write('info', m, e),
    warn: (m, e) => write('warn', m, e),
    error: (m, e) => write('error', m, e),
  };
}

export const silentLogger: Logger = createLogger('silent');
