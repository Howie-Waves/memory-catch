import { API_BASE } from '@memory-catch/contract/constants';

/** Error returned by the Memory-Catch API (or a network failure, status 0). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get isNetwork(): boolean {
    return this.status === 0;
  }
}

export interface HttpOptions {
  /** Origin of the local server, e.g. http://localhost:7749. Empty string = same origin. */
  baseUrl: string;
  fetch?: typeof fetch;
  /** Sent with every request, e.g. how the browser extension introduces itself. */
  headers?: () => Record<string, string> | Promise<Record<string, string>>;
}

export interface RequestInit2 {
  query?: Record<string, unknown>;
  json?: unknown;
  body?: BodyInit;
  contentType?: string;
  accept?: string;
  signal?: AbortSignal;
}

export type QueryValue = string | number | boolean | string[] | number[] | null | undefined;

export function toQueryString(query: Record<string, unknown> | undefined): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length) params.set(key, value.join(','));
    } else {
      params.set(key, String(value));
    }
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

export interface Http {
  readonly baseUrl: string;
  url(path: string, query?: Record<string, unknown>): string;
  request<T>(method: string, path: string, init?: RequestInit2): Promise<T>;
  raw(method: string, path: string, init?: RequestInit2): Promise<Response>;
}

export function createHttp(opts: HttpOptions): Http {
  const baseUrl = opts.baseUrl.replace(/\/+$/, '');
  const doFetch: typeof fetch = opts.fetch ?? ((input, init) => globalThis.fetch(input, init));

  const url = (path: string, query?: Record<string, unknown>) => `${baseUrl}${API_BASE}${path}${toQueryString(query)}`;

  async function raw(method: string, path: string, init: RequestInit2 = {}): Promise<Response> {
    const headers: Record<string, string> = { ...(await opts.headers?.()) };
    let body = init.body;
    if (init.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(init.json);
    } else if (init.contentType) {
      headers['content-type'] = init.contentType;
    } else if (method !== 'GET' && method !== 'HEAD') {
      headers['content-type'] = 'application/json';
    }
    if (init.accept) headers.accept = init.accept;
    try {
      return await doFetch(url(path, init.query), { method, headers, body, signal: init.signal });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new ApiError(0, 'network', '无法连接到 Memory-Catch 服务，请确认它已经启动');
    }
  }

  async function request<T>(method: string, path: string, init: RequestInit2 = {}): Promise<T> {
    const response = await raw(method, path, init);
    if (!response.ok) throw await errorFromResponse(response);
    return (await response.json()) as T;
  }

  return { baseUrl, url, request, raw };
}

export async function errorFromResponse(response: Response): Promise<ApiError> {
  let body: { error?: { code?: string; message?: string; details?: unknown } } | undefined;
  try {
    body = (await response.json()) as typeof body;
  } catch {
    body = undefined;
  }
  return new ApiError(
    response.status,
    body?.error?.code ?? 'http_error',
    body?.error?.message ?? `请求失败（HTTP ${response.status}）`,
    body?.error?.details,
  );
}
