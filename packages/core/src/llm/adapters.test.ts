import { afterEach, describe, expect, it } from 'vitest';
import { AnthropicLlm } from './anthropic';
import { OpenAiLlm } from './openai';
import { LlmError } from './errors';
import { extractJson } from './json';
import type { LlmClient, LlmMessage, LlmStreamEvent } from './types';
import { anthropicStream, openAiStream, startMockServer } from '../test/mock-llm-server';

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function run(client: LlmClient, messages: LlmMessage[], withTools = false) {
  const events: LlmStreamEvent[] = [];
  for await (const event of client.stream({
    system: 'sys',
    messages,
    tools: withTools
      ? [{ name: 'search_memories', description: 'search', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } }]
      : undefined,
  })) {
    events.push(event);
  }
  const text = events.flatMap((e) => (e.type === 'text' ? [e.delta] : [])).join('');
  const done = events.find((e) => e.type === 'done');
  if (!done || done.type !== 'done') throw new Error('no done event');
  return { text, done, deltas: events.filter((e) => e.type === 'text').length };
}

describe('AnthropicLlm', () => {
  it('streams text and reports usage', async () => {
    const server = await startMockServer(() => ({ sse: anthropicStream([{ type: 'text', text: '你好，世界！' }]) }));
    close = server.close;
    const llm = new AnthropicLlm({ format: 'anthropic', baseUrl: server.url, apiKey: 'test-key', model: 'm1' }, { maxRetries: 0 });
    const { text, done, deltas } = await run(llm, [{ role: 'user', content: 'hi' }]);
    expect(text).toBe('你好，世界！');
    expect(deltas).toBeGreaterThan(1);
    expect(done.stopReason).toBe('end');
    expect(done.usage).toEqual({ inputTokens: 12, outputTokens: 20 });
    expect(server.requests[0]!.path).toBe('/v1/messages');
    expect(server.requests[0]!.body).toMatchObject({ model: 'm1', system: 'sys', stream: true, messages: [{ role: 'user', content: 'hi' }] });
  });

  it('round-trips tool calls and replays raw blocks verbatim', async () => {
    const server = await startMockServer((_req, i) =>
      i === 0
        ? {
            sse: anthropicStream(
              [
                { type: 'text', text: '我搜一下。' },
                { type: 'tool_use', id: 'toolu_1', name: 'search_memories', input: { query: 'rag 检索' } },
              ],
              'tool_use',
            ),
          }
        : { sse: anthropicStream([{ type: 'text', text: '找到了 [#3]' }]) },
    );
    close = server.close;
    const llm = new AnthropicLlm({ format: 'anthropic', baseUrl: server.url, apiKey: 'k', model: 'm1' }, { maxRetries: 0 });
    const first = await run(llm, [{ role: 'user', content: 'q' }], true);
    expect(first.done.stopReason).toBe('tool_use');
    expect(first.done.message.toolCalls).toEqual([{ id: 'toolu_1', name: 'search_memories', input: { query: 'rag 检索' } }]);

    const second = await run(
      llm,
      [
        { role: 'user', content: 'q' },
        first.done.message,
        { role: 'tool_results', results: [{ toolCallId: 'toolu_1', name: 'search_memories', content: '{"results":[]}' }] },
      ],
      true,
    );
    expect(second.text).toBe('找到了 [#3]');
    const body = server.requests[1]!.body;
    expect(body.tools[0]).toEqual({ name: 'search_memories', description: 'search', input_schema: expect.objectContaining({ type: 'object' }) });
    expect(body.messages[1].role).toBe('assistant');
    expect(body.messages[1].content).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'tool_use', id: 'toolu_1', input: { query: 'rag 检索' } })]),
    );
    expect(body.messages[2]).toEqual({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '{"results":[]}' }],
    });
  });

  it('sends explicit credentials and ignores ANTHROPIC_* environment variables', async () => {
    const server = await startMockServer(() => ({ sse: anthropicStream([{ type: 'text', text: 'ok' }]) }));
    close = server.close;
    const saved = { token: process.env.ANTHROPIC_AUTH_TOKEN, base: process.env.ANTHROPIC_BASE_URL };
    process.env.ANTHROPIC_AUTH_TOKEN = 'PROXY_MANAGED';
    process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:1';
    try {
      const llm = new AnthropicLlm({ format: 'anthropic', baseUrl: server.url, apiKey: 'sk-mine', model: 'm' }, { maxRetries: 0 });
      await run(llm, [{ role: 'user', content: 'x' }]);
    } finally {
      process.env.ANTHROPIC_AUTH_TOKEN = saved.token;
      process.env.ANTHROPIC_BASE_URL = saved.base;
      if (saved.token === undefined) delete process.env.ANTHROPIC_AUTH_TOKEN;
      if (saved.base === undefined) delete process.env.ANTHROPIC_BASE_URL;
    }
    const headers = server.requests[0]!.headers;
    expect(headers.authorization).toBe('Bearer sk-mine');
    expect(headers['x-api-key']).toBe('sk-mine');
  });

  it('maps HTTP and network errors to actionable codes', async () => {
    const server = await startMockServer(() => ({
      status: 401,
      body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } },
    }));
    close = server.close;
    const llm = new AnthropicLlm({ format: 'anthropic', baseUrl: server.url, apiKey: 'bad', model: 'm' }, { maxRetries: 0 });
    await expect(run(llm, [{ role: 'user', content: 'x' }])).rejects.toMatchObject({ code: 'auth' });
    await expect(run(llm, [{ role: 'user', content: 'x' }])).rejects.toThrow(/invalid x-api-key/);

    const offline = new AnthropicLlm({ format: 'anthropic', baseUrl: 'http://127.0.0.1:9', apiKey: 'k', model: 'm' }, { maxRetries: 0 });
    await expect(run(offline, [{ role: 'user', content: 'x' }])).rejects.toMatchObject({ code: 'connection' });
  });

  it('lists models', async () => {
    const server = await startMockServer(() => ({
      body: {
        data: [{ id: 'model-a', type: 'model', display_name: 'A', created_at: '2026-01-01T00:00:00Z' }],
        has_more: false,
        first_id: 'model-a',
        last_id: 'model-a',
      },
    }));
    close = server.close;
    const llm = new AnthropicLlm({ format: 'anthropic', baseUrl: server.url, apiKey: 'k', model: 'm' }, { maxRetries: 0 });
    expect(await llm.listModels()).toEqual(['model-a']);
  });
});

describe('OpenAiLlm', () => {
  it('streams text', async () => {
    const server = await startMockServer(() => ({ sse: openAiStream({ text: 'Hello there', finish: 'stop' }) }));
    close = server.close;
    const llm = new OpenAiLlm({ format: 'openai', baseUrl: `${server.url}/v1`, apiKey: 'k', model: 'gpt-x' }, { maxRetries: 0 });
    const { text, done } = await run(llm, [{ role: 'user', content: 'hi' }]);
    expect(text).toBe('Hello there');
    expect(done.stopReason).toBe('end');
    const body = server.requests[0]!.body;
    expect(server.requests[0]!.path).toBe('/v1/chat/completions');
    expect(body.messages).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
    ]);
    expect(body.max_tokens).toBe(4096);
    expect(server.requests[0]!.headers.authorization).toBe('Bearer k');
  });

  it('reassembles parallel tool calls streamed in fragments', async () => {
    const server = await startMockServer((_req, i) =>
      i === 0
        ? {
            sse: openAiStream({
              reasoning: '用户想找资料，先检索。',
              toolCalls: [
                { id: 'call_a', name: 'search_memories', args: '{"query":"稀疏注意力"}' },
                { id: 'call_b', name: 'search_memories', args: '{"query":"sparse attention"}' },
              ],
              finish: 'tool_calls',
            }),
          }
        : { sse: openAiStream({ text: '找到了', finish: 'stop' }) },
    );
    close = server.close;
    const llm = new OpenAiLlm({ format: 'openai', baseUrl: `${server.url}/v1`, apiKey: 'k', model: 'm' }, { maxRetries: 0 });
    const first = await run(llm, [{ role: 'user', content: 'q' }], true);
    expect(first.done.stopReason).toBe('tool_use');
    expect(first.done.message.toolCalls).toEqual([
      { id: 'call_a', name: 'search_memories', input: { query: '稀疏注意力' } },
      { id: 'call_b', name: 'search_memories', input: { query: 'sparse attention' } },
    ]);

    await run(
      llm,
      [
        { role: 'user', content: 'q' },
        first.done.message,
        {
          role: 'tool_results',
          results: [
            { toolCallId: 'call_a', name: 'search_memories', content: 'A' },
            { toolCallId: 'call_b', name: 'search_memories', content: 'B' },
          ],
        },
      ],
      true,
    );
    const body = server.requests[1]!.body;
    expect(body.tools[0]).toMatchObject({ type: 'function', function: { name: 'search_memories' } });
    expect(body.messages[2]).toMatchObject({
      role: 'assistant',
      reasoning_content: '用户想找资料，先检索。',
      tool_calls: [
        { id: 'call_a', type: 'function', function: { name: 'search_memories', arguments: '{"query":"稀疏注意力"}' } },
        { id: 'call_b', type: 'function', function: { name: 'search_memories' } },
      ],
    });
    expect(body.messages.slice(3)).toEqual([
      { role: 'tool', tool_call_id: 'call_a', content: 'A' },
      { role: 'tool', tool_call_id: 'call_b', content: 'B' },
    ]);
  });

  it('flags tool arguments that are not valid JSON instead of crashing', async () => {
    const server = await startMockServer(() => ({
      sse: openAiStream({ toolCalls: [{ id: 'c1', name: 'search_memories', args: '{"query": "x' }], finish: 'tool_calls' }),
    }));
    close = server.close;
    const llm = new OpenAiLlm({ format: 'openai', baseUrl: `${server.url}/v1`, apiKey: 'k', model: 'm' }, { maxRetries: 0 });
    const { done } = await run(llm, [{ role: 'user', content: 'q' }], true);
    expect(done.message.toolCalls?.[0]?.inputError).toMatch(/JSON/);
  });

  it('maps errors and lists models', async () => {
    const server = await startMockServer((req) =>
      req.path.endsWith('/models')
        ? { body: { object: 'list', data: [{ id: 'b', object: 'model', created: 0, owned_by: 'x' }, { id: 'a', object: 'model', created: 0, owned_by: 'x' }] } }
        : { status: 401, body: { error: { message: 'Incorrect API key provided', type: 'invalid_request_error' } } },
    );
    close = server.close;
    const llm = new OpenAiLlm({ format: 'openai', baseUrl: `${server.url}/v1`, apiKey: 'bad', model: 'm' }, { maxRetries: 0 });
    const error = await run(llm, [{ role: 'user', content: 'x' }]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ code: 'auth', permanent: true });
    expect(await llm.listModels()).toEqual(['a', 'b']);
  });
});

describe('extractJson', () => {
  it('handles fences, prose and braces inside strings', () => {
    expect(extractJson('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(extractJson('好的，结果如下：{"summary": "用 {} 表示集合", "n": 2} 完毕')).toEqual({ summary: '用 {} 表示集合', n: 2 });
    expect(() => extractJson('no json here')).toThrow();
  });
});
