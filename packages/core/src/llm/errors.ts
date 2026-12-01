export type LlmErrorCode =
  | 'auth'
  | 'not_found'
  | 'rate_limit'
  | 'connection'
  | 'timeout'
  | 'bad_request'
  | 'server'
  | 'refusal'
  | 'aborted'
  | 'not_configured'
  | 'unknown';

const MESSAGES: Record<LlmErrorCode, string> = {
  auth: 'API Key 无效或没有权限，请在设置中检查密钥',
  not_found: '找不到模型或接口地址，请检查 Base URL 和模型名',
  rate_limit: '请求太频繁或额度不足，请稍后再试',
  connection: '无法连接到模型服务，请检查地址、网络或代理',
  timeout: '模型服务响应超时',
  bad_request: '模型服务拒绝了请求（参数或格式不兼容）',
  server: '模型服务内部出错，请稍后再试',
  refusal: '模型拒绝回答这个请求',
  aborted: '请求已取消',
  not_configured: '还没有配置模型，请先在设置中填写模型服务',
  unknown: '调用模型时出现未知错误',
};

/** Messages of errors that mean "unreachable right now" (stored in items.last_error). */
export const OUTAGE_MESSAGES = [MESSAGES.connection, MESSAGES.timeout, MESSAGES.server, MESSAGES.rate_limit];

/** Provider-neutral model error with an actionable Chinese message. */
export class LlmError extends Error {
  constructor(
    readonly code: LlmErrorCode,
    readonly detail?: string,
    readonly status?: number,
  ) {
    super(detail ? `${MESSAGES[code]}（${detail}）` : MESSAGES[code]);
    this.name = 'LlmError';
  }

  /** Errors that will not fix themselves by retrying. */
  get permanent(): boolean {
    return this.code === 'auth' || this.code === 'not_found' || this.code === 'bad_request' || this.code === 'not_configured' || this.code === 'refusal';
  }
}

export function codeForStatus(status: number | undefined): LlmErrorCode {
  if (status === undefined) return 'unknown';
  if (status === 401 || status === 403) return 'auth';
  if (status === 404) return 'not_found';
  if (status === 408) return 'timeout';
  if (status === 429) return 'rate_limit';
  if (status === 400 || status === 409 || status === 413 || status === 422) return 'bad_request';
  if (status >= 500) return 'server';
  return 'unknown';
}

/** Pulls the provider's own error message out of an SDK error, shortened. */
export function shortDetail(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const e = error as { error?: { error?: { message?: unknown }; message?: unknown }; message?: unknown; status?: number };
  const inner = e.error?.error?.message ?? e.error?.message ?? e.message;
  if (typeof inner !== 'string' || !inner.trim()) return e.status ? `HTTP ${e.status}` : undefined;
  return inner.replace(/\s+/g, ' ').trim().slice(0, 240);
}
