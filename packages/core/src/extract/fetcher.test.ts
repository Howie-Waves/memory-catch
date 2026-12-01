import { describe, expect, it } from 'vitest';
import { describeNetworkError, fetchResource } from './fetcher';

const failing = (cause: Record<string, unknown>) => (async () => {
  throw Object.assign(new TypeError('fetch failed'), { cause });
}) as unknown as typeof fetch;

describe('describeNetworkError', () => {
  it('says what went wrong instead of "fetch failed"', async () => {
    const url = 'https://huggingface.co/papers/1';
    await expect(fetchResource(url, { fetchImpl: failing({ code: 'ENOTFOUND' }) })).rejects.toThrow('找不到 huggingface.co');
    await expect(fetchResource(url, { fetchImpl: failing({ code: 'ECONNREFUSED' }) })).rejects.toThrow('拒绝连接');
    await expect(fetchResource(url, { fetchImpl: failing({ code: 'UND_ERR_CONNECT_TIMEOUT' }) })).rejects.toThrow('响应超时');
    expect(describeNetworkError(Object.assign(new Error('aborted'), { name: 'TimeoutError' }), url)).toBe('huggingface.co 响应超时（网络慢，或需要代理）');
  });
});
