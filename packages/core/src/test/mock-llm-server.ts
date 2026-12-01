import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RecordedRequest {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  body: any;
}

export interface MockResponse {
  status?: number;
  body?: unknown;
  /** Raw Server-Sent Event frames. */
  sse?: string[];
}

export type Responder = (request: RecordedRequest, index: number) => MockResponse;

/** Local HTTP server that imitates a model provider (Anthropic or OpenAI wire format). */
export async function startMockServer(responder: Responder) {
  const requests: RecordedRequest[] = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const recorded: RecordedRequest = {
      method: req.method ?? 'GET',
      path: req.url ?? '/',
      headers: req.headers,
      body: raw ? JSON.parse(raw) : undefined,
    };
    requests.push(recorded);
    const out = responder(recorded, requests.length - 1);
    if (out.sse) {
      res.writeHead(out.status ?? 200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      for (const frame of out.sse) res.write(frame);
      res.end();
      return;
    }
    res.writeHead(out.status ?? 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(out.body ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function pieces(text: string, size: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out.length ? out : [''];
}

type AnthropicBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };

export function anthropicStream(blocks: AnthropicBlock[], stopReason = 'end_turn'): string[] {
  const ev = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  const frames = [
    ev('message_start', {
      type: 'message_start',
      message: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'mock-model',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 12, output_tokens: 1 },
      },
    }),
  ];
  blocks.forEach((block, index) => {
    if (block.type === 'text') {
      frames.push(ev('content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }));
      for (const piece of pieces(block.text, 4)) {
        frames.push(ev('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: piece } }));
      }
    } else {
      frames.push(
        ev('content_block_start', {
          type: 'content_block_start',
          index,
          content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} },
        }),
      );
      for (const piece of pieces(JSON.stringify(block.input), 7)) {
        frames.push(
          ev('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: piece } }),
        );
      }
    }
    frames.push(ev('content_block_stop', { type: 'content_block_stop', index }));
  });
  frames.push(
    ev('message_delta', { type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 20 } }),
  );
  frames.push(ev('message_stop', { type: 'message_stop' }));
  return frames;
}

export function openAiStream(opts: {
  text?: string;
  reasoning?: string;
  toolCalls?: { id: string; name: string; args: string }[];
  finish: 'stop' | 'tool_calls' | 'length';
}): string[] {
  const frame = (delta: unknown, finish: string | null = null) =>
    `data: ${JSON.stringify({
      id: 'chatcmpl-test',
      object: 'chat.completion.chunk',
      created: 0,
      model: 'mock-model',
      choices: [{ index: 0, delta, finish_reason: finish }],
    })}\n\n`;
  const frames = [frame({ role: 'assistant', content: '' })];
  for (const piece of opts.reasoning ? pieces(opts.reasoning, 5) : []) frames.push(frame({ reasoning_content: piece }));
  for (const piece of opts.text ? pieces(opts.text, 4) : []) frames.push(frame({ content: piece }));
  (opts.toolCalls ?? []).forEach((call, index) => {
    frames.push(frame({ tool_calls: [{ index, id: call.id, type: 'function', function: { name: call.name, arguments: '' } }] }));
    for (const piece of pieces(call.args, 5)) frames.push(frame({ tool_calls: [{ index, function: { arguments: piece } }] }));
  });
  frames.push(frame({}, opts.finish));
  frames.push('data: [DONE]\n\n');
  return frames;
}
