import { PermanentJobError } from '../jobs/types';

export interface FetchedResource {
  kind: 'html' | 'pdf' | 'other';
  url: string;
  contentType: string;
  text?: string;
  bytes?: Uint8Array;
}

export interface FetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  fetchImpl?: typeof fetch;
}

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 MemoryCatch/0.1';

function charsetOf(contentType: string, head: Uint8Array): string {
  const fromHeader = /charset=["']?([\w-]+)/i.exec(contentType)?.[1];
  if (fromHeader) return fromHeader.toLowerCase();
  const sniff = new TextDecoder('latin1').decode(head.subarray(0, 4096));
  return /<meta[^>]+charset=["']?([\w-]+)/i.exec(sniff)?.[1]?.toLowerCase() ?? 'utf-8';
}

function decode(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/**
 * Server-side download used when the browser could not provide content
 * (discarded tabs, links captured from the context menu, PDFs not uploaded).
 */
/** Turns Node's terse network errors ("fetch failed") into something a person can act on. */
export function describeNetworkError(error: unknown, url: string): string {
  const host = (() => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  })();
  const e = error as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = e.cause?.code ?? '';
  if (e.name === 'TimeoutError' || e.name === 'AbortError' || /timeout/i.test(code)) return `${host} 响应超时（网络慢，或需要代理）`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `找不到 ${host}（域名解析失败，检查网络）`;
  if (code === 'ECONNREFUSED') return `${host} 拒绝连接（若用了代理，检查代理软件是否在运行）`;
  if (code === 'ECONNRESET' || code.startsWith('ERR_SSL') || code.startsWith('UND_ERR')) return `与 ${host} 的连接被中断（网络或代理问题）`;
  return `连不上 ${host}：${e.cause?.message ?? e.message ?? '网络错误'}`;
}

export async function fetchResource(url: string, opts: FetchOptions = {}): Promise<FetchedResource> {
  const maxBytes = opts.maxBytes ?? 20 * 1024 * 1024;
  let response: Response;
  try {
    response = await (opts.fetchImpl ?? fetch)(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    });
  } catch (error) {
    throw new Error(describeNetworkError(error, url), { cause: error });
  }
  if (!response.ok) {
    const message = `下载页面失败：HTTP ${response.status}`;
    // missing pages and pages behind a login will not appear by retrying
    if ([401, 403, 404, 410, 451].includes(response.status)) throw new PermanentJobError(message);
    throw new Error(message);
  }
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > maxBytes) throw new PermanentJobError(`页面太大（${Math.round(declared / 1e6)}MB）`);

  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          throw new PermanentJobError(`页面太大（超过 ${Math.round(maxBytes / 1e6)}MB）`);
        }
        chunks.push(value);
      }
    } catch (error) {
      // the download can also stall halfway (slow proxy): that is a network problem, not a bad page
      if (error instanceof PermanentJobError) throw error;
      throw new Error(describeNetworkError(error, url), { cause: error });
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  const finalUrl = response.url || url;
  const isPdf = contentType.includes('application/pdf') || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46);
  if (isPdf) return { kind: 'pdf', url: finalUrl, contentType, bytes };
  if (!contentType || /html|xml|text\/plain/.test(contentType)) {
    return { kind: 'html', url: finalUrl, contentType, text: decode(bytes, charsetOf(contentType, bytes)) };
  }
  return { kind: 'other', url: finalUrl, contentType };
}
