import { afterEach, describe, expect, it } from 'vitest';
import { ThinkFilter, stripThinking } from './think-filter';
import { extractJson } from './json';
import { OpenAiLlm } from './openai';
import { openAiStream, startMockServer } from '../test/mock-llm-server';

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

describe('ThinkFilter', () => {
  it('hides reasoning even when tags are split across chunks', () => {
    const filter = new ThinkFilter();
    const chunks = ['<thi', 'nk>用户想找 {论文}', '，先想想…</th', 'ink>\n\n答案是', ' [#3]。'];
    const visible = chunks.map((c) => filter.push(c)).join('') + filter.flush();
    expect(visible).toBe('答案是 [#3]。');
  });

  it('passes ordinary text through, including lone angle brackets', () => {
    const filter = new ThinkFilter();
    const visible = ['a < b and <thin', 'g> is not a tag'].map((c) => filter.push(c)).join('') + filter.flush();
    expect(visible).toBe('a < b and <thing> is not a tag');
  });

  it('drops an unterminated reasoning block', () => {
    expect(stripThinking('前言<think>没写完')).toBe('前言');
  });
});

describe('extractJson with reasoning models', () => {
  it('ignores braces inside the reasoning block', () => {
    const output = '<think>输出应该像 {summary: …} 这样</think>\n好的：{"summary": "稀疏注意力", "kind": "paper"}';
    expect(extractJson(output)).toEqual({ summary: '稀疏注意力', kind: 'paper' });
  });

  it('skips stray braces in prose before the object', () => {
    expect(extractJson('集合写作 {a, b}。结果：{"ok": true}')).toEqual({ ok: true });
  });
});

describe('OpenAiLlm with inline reasoning', () => {
  it('streams only the answer, not the <think> block', async () => {
    const server = await startMockServer(() => ({ sse: openAiStream({ text: '<think>让我想想</think>\n\n找到了 [#1]', finish: 'stop' }) }));
    close = server.close;
    const llm = new OpenAiLlm({ format: 'openai', baseUrl: `${server.url}/v1`, apiKey: 'k', model: 'qwen3' }, { maxRetries: 0 });
    let streamed = '';
    let final = '';
    for await (const event of llm.stream({ system: 's', messages: [{ role: 'user', content: 'q' }] })) {
      if (event.type === 'text') streamed += event.delta;
      else final = event.message.content;
    }
    expect(streamed).toBe('找到了 [#1]');
    expect(final).toBe('找到了 [#1]');
  });
});
